import fs from 'fs'
import path from 'path'
import { getWorkspacePath } from './state'

export function getJobDir(jobId: string): string {
  return path.join(getWorkspacePath(), 'jobs', jobId)
}

export function ensureJobDir(jobId: string): string {
  const base = getJobDir(jobId)
  for (const sub of ['assets/images', 'assets/brand', 'assets/content', 'slides']) {
    fs.mkdirSync(path.join(base, sub), { recursive: true })
  }
  return base
}

export function writeJobFile(jobId: string, relativePath: string, content: string | Buffer) {
  const full = path.join(getJobDir(jobId), relativePath)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

export function readJobFile(jobId: string, relativePath: string): string | null {
  const full = path.join(getJobDir(jobId), relativePath)
  if (!fs.existsSync(full)) return null
  return fs.readFileSync(full, 'utf-8')
}

export function getAgentConfigDir(agentId: string): string {
  return path.join(getWorkspacePath(), 'agents', agentId)
}

export function readAgentFile(agentId: string, filename: string): string {
  const agentPath = path.join(getAgentConfigDir(agentId), filename)
  if (fs.existsSync(agentPath)) return fs.readFileSync(agentPath, 'utf-8')
  const globalPath = path.join(getAgentConfigDir('_global'), filename)
  if (fs.existsSync(globalPath)) return fs.readFileSync(globalPath, 'utf-8')
  return ''
}

export function writeAgentFile(agentId: string, filename: string, content: string) {
  const dir = getAgentConfigDir(agentId)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, filename), content, 'utf-8')
}

// ── Shared asset library ──────────────────────────────────────────────────────

export function getLibraryDir(): string {
  return path.join(getWorkspacePath(), 'library')
}

export function ensureLibraryDir(): string {
  const base = getLibraryDir()
  for (const sub of ['brand', 'images']) {
    fs.mkdirSync(path.join(base, sub), { recursive: true })
  }
  return base
}

export function writeLibraryFile(relativePath: string, content: string | Buffer) {
  const full = path.join(getLibraryDir(), relativePath)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
}

export function readLibraryFile(relativePath: string): string | null {
  const full = path.join(getLibraryDir(), relativePath)
  if (!fs.existsSync(full)) return null
  return fs.readFileSync(full, 'utf-8')
}

export function listJobImages(jobId: string): Array<{ name: string; path: string; size: number }> {
  const dir = path.join(getJobDir(jobId), 'assets', 'images')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(f => /\.(png|jpe?g|webp|svg)$/i.test(f))
    .map(f => {
      const full = path.join(dir, f)
      return { name: f, path: `assets/images/${f}`, size: fs.statSync(full).size }
    })
}

export function listLibraryImages(): Array<{ name: string; path: string; size: number }> {
  const dir = path.join(getLibraryDir(), 'images')
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter(f => /\.(png|jpe?g|webp|svg)$/i.test(f))
    .map(f => {
      const full = path.join(dir, f)
      return { name: f, path: `library/images/${f}`, size: fs.statSync(full).size }
    })
}

export function listAgentIds(): string[] {
  const agentsDir = path.join(getWorkspacePath(), 'agents')
  if (!fs.existsSync(agentsDir)) return []
  return fs
    .readdirSync(agentsDir)
    .filter(name => name !== '_global' && fs.statSync(path.join(agentsDir, name)).isDirectory())
}
