import { NextRequest, NextResponse } from 'next/server'
import { readAgentFile, writeAgentFile, listAgentIds } from '@/lib/workspace'

const FILES = ['SOUL.md', 'TOOLS.md', 'IDENTITY.md', 'AGENTS.md', 'MEMORY.md']

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!listAgentIds().includes(id)) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }
    const config: Record<string, string> = {}
    for (const file of FILES) {
      config[file] = readAgentFile(id, file)
    }
    return NextResponse.json({ id, config })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    if (!listAgentIds().includes(id)) {
      return NextResponse.json({ error: 'Agent not found' }, { status: 404 })
    }
    const body = await req.json() as Record<string, string>

    const updated: string[] = []
    for (const file of FILES) {
      if (typeof body[file] === 'string') {
        writeAgentFile(id, file, body[file])
        updated.push(file)
      }
    }

    return NextResponse.json({ id, updated })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
