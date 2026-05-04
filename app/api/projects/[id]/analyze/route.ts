import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { runFullPipeline } from '@/lib/ai-orchestrator'

// GET /api/projects/[id]/analyses - List project analyses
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

    const analyses = await prisma.analysis.findMany({
      where: { projectId: params.id },
      orderBy: { createdAt: 'desc' },
    })

    return NextResponse.json({ analyses })
  } catch (error) {
    console.error('List analyses error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/projects/[id]/analyze - Start full analysis pipeline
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
        documents: { where: { parseStatus: 'done' } },
      },
    })
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    if (project.documents.length === 0) {
      return NextResponse.json({ error: 'No parsed documents available' }, { status: 400 })
    }

    // Combine all document texts
    const documentContext = project.documents
      .map(d => `--- ${d.filename} ---\n${d.parsedText || ''}`)
      .join('\n\n')

    // Create analysis records (queued)
    const agents = ['nis2', 'iec62443', 'bestek', 'gap'] as const
    const analysisRecords = await Promise.all(
      agents.map(agentType =>
        prisma.analysis.create({
          data: {
            projectId: params.id,
            agentType: agentType,
            status: 'queued',
          },
        })
      )
    )

    // Run pipeline asynchronously
    runFullPipeline(documentContext)
      .then(async (results) => {
        // Update each analysis record
        await Promise.all([
          prisma.analysis.update({
            where: { id: analysisRecords[0].id },
            data: { status: 'done', resultJson: JSON.stringify(results.nis2), completedAt: new Date() },
          }),
          prisma.analysis.update({
            where: { id: analysisRecords[1].id },
            data: { status: 'done', resultJson: JSON.stringify(results.iec62443), completedAt: new Date() },
          }),
          prisma.analysis.update({
            where: { id: analysisRecords[2].id },
            data: { status: 'done', resultJson: JSON.stringify(results.bestek), completedAt: new Date() },
          }),
          prisma.analysis.update({
            where: { id: analysisRecords[3].id },
            data: { status: 'done', resultJson: JSON.stringify(results.gap), completedAt: new Date() },
          }),
        ])

        // Update project status
        await prisma.project.update({
          where: { id: params.id },
          data: { status: 'active' },
        })
      })
      .catch(async (error) => {
        console.error('Analysis pipeline error:', error)
        // Mark analyses as failed
        await prisma.analysis.updateMany({
          where: { projectId: params.id, status: 'queued' },
          data: { status: 'failed' },
        })
      })

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: 'analysis.start',
        resourceType: 'project',
        resourceId: params.id,
      },
    })

    return NextResponse.json({
      message: 'Analysis pipeline started',
      analyses: analysisRecords.map(a => ({ id: a.id, agentType: a.agentType, status: a.status })),
    })
  } catch (error) {
    console.error('Start analysis error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}