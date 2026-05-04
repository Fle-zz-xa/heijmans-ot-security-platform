import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { chat } from '@/lib/ai-orchestrator'

// GET /api/projects/[id]/chat - Get chat history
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

    const messages = await prisma.chatMessage.findMany({
      where: { projectId: params.id },
      orderBy: { createdAt: 'asc' },
    })

    return NextResponse.json({ messages })
  } catch (error) {
    console.error('Get chat history error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/projects/[id]/chat - Send message and get AI response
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
        chatMessages: { orderBy: { createdAt: 'asc' }, take: 20 },
      },
    })
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    const body = await request.json()
    const { message } = body
    if (!message || typeof message !== 'string') {
      return NextResponse.json({ error: 'Message required' }, { status: 400 })
    }

    // Save user message
    await prisma.chatMessage.create({
      data: {
        projectId: params.id,
        role: 'user',
        content: message,
      },
    })

    // Get document context
    const documentContext = project.documents
      .map(d => `--- ${d.filename} ---\n${d.parsedText || ''}`)
      .join('\n\n')

    // Get chat history
    const history = project.chatMessages.map(m => ({
      role: m.role,
      content: m.content,
    }))

    // Get AI response
    const aiResponse = await chat(params.id, message, documentContext, history)

    // Save AI response
    const savedResponse = await prisma.chatMessage.create({
      data: {
        projectId: params.id,
        role: 'assistant',
        content: aiResponse,
      },
    })

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: 'chat.message',
        resourceType: 'project',
        resourceId: params.id,
      },
    })

    return NextResponse.json({ message: savedResponse })
  } catch (error) {
    console.error('Chat error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}