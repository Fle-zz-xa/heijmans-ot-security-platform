import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { generateSbDD } from '@/lib/ai-orchestrator'

// GET /api/projects/[id]/sbdd - Get latest SbDD document
export async function GET(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Verify ownership
    const project = await prisma.project.findFirst({
      where: { id: params.id, userId: session.user.id },
    })
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    const sbdd = await prisma.sbddDocument.findFirst({
      where: { projectId: params.id },
      orderBy: { version: 'desc' },
    })

    if (!sbdd) {
      return NextResponse.json({ error: 'No SbDD document found' }, { status: 404 })
    }

    return NextResponse.json({ sbdd })
  } catch (error) {
    console.error('Get SbDD error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/projects/[id]/sbdd/generate - Generate SbDD from analysis results
export async function POST(
  request: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const session = await getServerSession(authOptions)
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // Verify ownership
    const project = await prisma.project.findFirst({
      where: { id: params.id, userId: session.user.id },
      include: {
        analyses: { where: { status: 'done' } },
        documents: true,
      },
    })
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    if (project.analyses.length < 4) {
      return NextResponse.json({ 
        error: 'Not all analyses completed yet', 
        completed: project.analyses.length,
        required: 4 
      }, { status: 400 })
    }

    // Get analysis results
    const analyses = project.analyses.reduce((acc, a) => {
      acc[a.agentType] = JSON.parse(a.resultJson || '{}')
      return acc
    }, {} as Record<string, any>)

    // Project data for SbDD
    const projectData = {
      name: project.name,
      client: project.client,
      status: project.status,
      createdAt: project.createdAt,
    }

    // Generate SbDD using AI
    const markdownContent = await generateSbDD(projectData, {
      nis2: analyses.nis2,
      iec62443: analyses.iec62443,
      bestek: analyses.bestek,
      gap: analyses.gap,
    })

    // Get latest version number
    const latestSbdd = await prisma.sbddDocument.findFirst({
      where: { projectId: params.id },
      orderBy: { version: 'desc' },
    })
    const newVersion = (latestSbdd?.version || 0) + 1

    // Save SbDD document
    const sbdd = await prisma.sbddDocument.create({
      data: {
        projectId: params.id,
        version: newVersion,
        markdownContent,
      },
    })

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: 'sbdd.generate',
        resourceType: 'sbdd',
        resourceId: sbdd.id,
      },
    })

    // Update project status
    await prisma.project.update({
      where: { id: params.id },
      data: { status: 'complete' },
    })

    return NextResponse.json({ sbdd })
  } catch (error) {
    console.error('Generate SbDD error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}