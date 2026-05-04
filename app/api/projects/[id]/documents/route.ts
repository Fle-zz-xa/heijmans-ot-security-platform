import { NextRequest, NextResponse } from 'next/server'
import { getServerSession } from 'next-auth'
import { authOptions } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { writeFile, mkdir } from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { v4 as uuidv4 } from 'uuid'

const UPLOAD_DIR = process.env.UPLOAD_DIR || './uploads'
const MAX_FILE_SIZE = 50 * 1024 * 1024 // 50MB
const ALLOWED_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // xlsx
  'text/plain',
  'application/zip',
]

async function parseDocument(filepath: string, filetype: string): Promise<string> {
  // Import parsers dynamically to avoid bundling issues
  try {
    if (filetype === 'application/pdf') {
      const pdfParse = (await import('pdf-parse')).default
      const buffer = await (await import('fs/promises')).readFile(filepath)
      const data = await pdfParse(buffer)
      return data.text
    }
    
    if (filetype.includes('wordprocessingml')) {
      const mammoth = await import('mammoth')
      const result = await mammoth.extractRawText({ path: filepath })
      return result.value
    }
    
    if (filetype.includes('spreadsheetml')) {
      const XLSX = await import('xlsx')
      const workbook = XLSX.readFile(filepath)
      const sheets = workbook.SheetNames.map(name => {
        const sheet = workbook.Sheets[name]
        return XLSX.utils.sheet_to_csv(sheet)
      }).join('\n\n--- SHEET ---\n\n')
      return sheets
    }
    
    if (filetype === 'text/plain') {
      return await (await import('fs/promises')).readFile(filepath, 'utf-8')
    }
    
    return '[Binary file - content extraction not supported]'
  } catch (error) {
    console.error('Parse error:', error)
    return '[Failed to parse document]'
  }
}

// GET /api/projects/[id]/documents - List project documents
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

    const documents = await prisma.document.findMany({
      where: { projectId: params.id },
      orderBy: { uploadedAt: 'desc' },
    })

    return NextResponse.json({ documents })
  } catch (error) {
    console.error('List documents error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

// POST /api/projects/[id]/documents - Upload document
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
    })
    if (!project) {
      return NextResponse.json({ error: 'Project not found' }, { status: 404 })
    }

    const formData = await request.formData()
    const file = formData.get('file') as File
    
    if (!file) {
      return NextResponse.json({ error: 'No file provided' }, { status: 400 })
    }

    if (file.size > MAX_FILE_SIZE) {
      return NextResponse.json({ error: 'File too large (max 50MB)' }, { status: 400 })
    }

    if (!ALLOWED_TYPES.includes(file.type)) {
      return NextResponse.json({ 
        error: 'Invalid file type', 
        allowed: ALLOWED_TYPES 
      }, { status: 400 })
    }

    // Create upload directory
    const uploadPath = path.join(UPLOAD_DIR, params.id)
    if (!existsSync(uploadPath)) {
      await mkdir(uploadPath, { recursive: true })
    }

    // Generate unique filename
    const docId = uuidv4()
    const ext = file.name.split('.').pop() || 'bin'
    const filename = `${docId}.${ext}`
    const filepath = path.join(uploadPath, filename)

    // Write file
    const bytes = await file.arrayBuffer()
    const buffer = Buffer.from(bytes)
    await writeFile(filepath, buffer)

    // Create document record
    const document = await prisma.document.create({
      data: {
        id: docId,
        projectId: params.id,
        filename: file.name,
        filepath,
        filetype: file.type,
        filesize: file.size,
        parseStatus: 'pending',
      },
    })

    // Parse document asynchronously
    parseDocument(filepath, file.type)
      .then(async (text) => {
        await prisma.document.update({
          where: { id: docId },
          data: { parsedText: text, parseStatus: 'done' },
        })
      })
      .catch(async (error) => {
        console.error('Parse error:', error)
        await prisma.document.update({
          where: { id: docId },
          data: { parseStatus: 'failed' },
        })
      })

    // Audit log
    await prisma.auditLog.create({
      data: {
        userId: session.user.id,
        action: 'document.upload',
        resourceType: 'document',
        resourceId: docId,
      },
    })

    return NextResponse.json({ document }, { status: 201 })
  } catch (error) {
    console.error('Upload error:', error)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}