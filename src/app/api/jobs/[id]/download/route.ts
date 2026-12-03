import { NextRequest, NextResponse } from 'next/server'
import { readFileSync, readdirSync, existsSync } from 'fs'
import { join, resolve, sep, basename } from 'path'
import { readJobForUser } from '@/lib/state'
import { getCurrentUserId } from '@/lib/auth'

// ── Minimal pure-Node ZIP (store, no compression) ─────────────────────────────

function crc32(buf: Buffer): number {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[i] = c
  }
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function makeZip(files: { name: string; data: Buffer }[]): Buffer {
  const now = new Date()
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2)

  const parts: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0

  for (const { name, data } of files) {
    const nameBytes = Buffer.from(name, 'utf8')
    const crc = crc32(data)
    const size = data.length

    const local = Buffer.alloc(30 + nameBytes.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(0, 6)
    local.writeUInt16LE(0, 8)          // stored
    local.writeUInt16LE(dosTime, 10)
    local.writeUInt16LE(dosDate, 12)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(size, 18)
    local.writeUInt32LE(size, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    nameBytes.copy(local, 30)
    parts.push(local, data)

    const central = Buffer.alloc(46 + nameBytes.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(0x0314, 4)
    central.writeUInt16LE(20, 6)
    central.writeUInt16LE(0, 8)
    central.writeUInt16LE(0, 10)
    central.writeUInt16LE(dosTime, 12)
    central.writeUInt16LE(dosDate, 14)
    central.writeUInt32LE(crc, 16)
    central.writeUInt32LE(size, 20)
    central.writeUInt32LE(size, 24)
    central.writeUInt16LE(nameBytes.length, 28)
    central.writeUInt16LE(0, 30)
    central.writeUInt16LE(0, 32)
    central.writeUInt16LE(0, 34)
    central.writeUInt16LE(0, 36)
    central.writeUInt32LE(0, 38)
    central.writeUInt32LE(offset, 42)
    nameBytes.copy(central, 46)
    centrals.push(central)

    offset += local.length + data.length
  }

  const centralDir = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(files.length, 8)
  eocd.writeUInt16LE(files.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...parts, centralDir, eocd])
}

// ── Route ─────────────────────────────────────────────────────────────────────

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const job = readJobForUser(id, await getCurrentUserId())
    if (!job) return NextResponse.json({ error: 'Job not found' }, { status: 404 })

    const jobDir = join(process.cwd(), 'data', 'jobs', id)
    const files: { name: string; data: Buffer }[] = []

    // Slides in sorted order
    const slidesDir = join(jobDir, 'slides')
    if (existsSync(slidesDir)) {
      const pngs = readdirSync(slidesDir).filter(f => f.endsWith('.png')).sort()
      for (const png of pngs) {
        files.push({ name: `slides/${png}`, data: readFileSync(join(slidesDir, png)) })
      }
    }

    // Caption
    const captionPath = join(jobDir, 'caption.txt')
    if (existsSync(captionPath)) {
      files.push({ name: 'caption.txt', data: readFileSync(captionPath) })
    }

    // Content
    const contentPath = join(jobDir, 'content.json')
    if (existsSync(contentPath)) {
      files.push({ name: 'content.json', data: readFileSync(contentPath) })
    }

    // Motion Deck final video — additive, other formats untouched.
    // Path containment check: never stream a file outside this job's own
    // folder, even though finalVideoPath is server-set, not user input.
    if (job.format === 'motion_deck' && job.finalVideoPath) {
      const jobDirResolved = resolve(jobDir) + sep
      const videoPathResolved = resolve(job.finalVideoPath)
      if (videoPathResolved.startsWith(jobDirResolved) && existsSync(videoPathResolved)) {
        files.push({ name: `motion/${basename(videoPathResolved)}`, data: readFileSync(videoPathResolved) })
      }
      // Missing/outside-folder video: fall through silently — zip still
      // ships with whatever else exists (content.json etc.), never a 500.
    }

    if (files.length === 0) {
      return NextResponse.json({ error: 'No files found for this job' }, { status: 404 })
    }

    const zip = makeZip(files)
    const slug = (job.topic ?? id).replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40)

    return new NextResponse(new Uint8Array(zip), {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${slug}.zip"`,
        'Content-Length': String(zip.length),
      },
    })
  } catch (err) {
    return NextResponse.json({ error: String(err) }, { status: 500 })
  }
}
