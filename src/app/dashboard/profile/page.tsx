'use client'

import { useState, useEffect, useRef } from 'react'
import { api } from '@/lib/api-client'
import type { Profile, BrandStyle, PaletteColor } from '@/lib/schemas'

// ── Constants ──────────────────────────────────────────────────────────────────

const FONT_OPTIONS = [
  { value: 'barlow-condensed', label: 'Barlow Condensed' },
  { value: 'barlow',           label: 'Barlow'           },
  { value: 'inter',            label: 'Inter'            },
  { value: 'space-grotesk',    label: 'Space Grotesk'   },
  { value: 'dm-sans',          label: 'DM Sans'          },
  { value: 'playfair',         label: 'Playfair Display' },
]

const TEXT_ROLES = [
  { key: 'title',      label: 'Title / Heading'  },
  { key: 'subheading', label: 'Subheading'        },
  { key: 'body',       label: 'Body / Paragraph'  },
  { key: 'footer',     label: 'Footer'            },
] as const

const BASE_COLORS = [
  { hex: '#111111', label: 'Black' },
  { hex: '#F5F0E8', label: 'Cream' },
]

const DEFAULT_BRAND_STYLE: BrandStyle = {
  palette: [],
  textStyles: {
    title:      { font: 'barlow-condensed', size: 84, colorId: 'auto' },
    subheading: { font: 'barlow',           size: 18, colorId: 'auto' },
    body:       { font: 'barlow',           size: 30, colorId: 'auto' },
    footer:     { font: 'barlow',           size: 20, colorId: 'auto' },
  },
}

const empty: Profile = {
  name: '', offer: '', audience: '', tone: '',
  goal: 'saves & shares over vanity metrics',
  topicsFavor: '', topicsAvoid: '',
  brandName: '', brandLogoPath: '', instagramHandle: '',
  accentColor: '#B5421A', defaultFont: 'barlow',
  language: 'en', topicsWindow: 7, niche: '', blogRules: '',
  brandStyle: DEFAULT_BRAND_STYLE,
}

function mergeBrandStyle(raw: BrandStyle | undefined): BrandStyle {
  const d = DEFAULT_BRAND_STYLE
  const r = raw ?? {}
  return {
    palette: (r as BrandStyle).palette ?? [],
    textStyles: {
      title:      { ...d.textStyles.title,      ...((r as BrandStyle).textStyles?.title      ?? {}) },
      subheading: { ...d.textStyles.subheading, ...((r as BrandStyle).textStyles?.subheading ?? {}) },
      body:       { ...d.textStyles.body,       ...((r as BrandStyle).textStyles?.body       ?? {}) },
      footer:     { ...d.textStyles.footer,     ...((r as BrandStyle).textStyles?.footer     ?? {}) },
    },
  }
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function Field({
  label, hint, value, onChange, placeholder, multiline = false,
}: {
  label: string; hint: string; value: string; onChange: (v: string) => void; placeholder?: string; multiline?: boolean
}) {
  const cls = `w-full text-[14px] text-black bg-white border border-zinc-200 rounded-xl px-4 py-3
    placeholder:text-zinc-300 focus:outline-none focus:border-black transition-colors resize-none`
  return (
    <div>
      <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-black mb-1.5">{label}</label>
      {multiline
        ? <textarea rows={2} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={cls} />
        : <input type="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className={cls} />
      }
      <p className="text-[11px] text-zinc-400 mt-1">{hint}</p>
    </div>
  )
}

function SectionDivider({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 mb-5">
      <div className="h-px flex-1 bg-zinc-100" />
      <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-zinc-400">{label}</span>
      <div className="h-px flex-1 bg-zinc-100" />
    </div>
  )
}

// ── Main component ─────────────────────────────────────────────────────────────

export default function ProfilePage() {
  const [form, setForm] = useState<Profile>(empty)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [logoPreview, setLogoPreview] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.getProfile()
      .then(p => {
        setForm({ ...empty, ...p, brandStyle: mergeBrandStyle((p as Profile).brandStyle) })
        if (p.brandLogoPath) setLogoPreview(`/api/profile/logo/preview`)
      })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [])

  function set(key: keyof Profile, value: string) {
    setForm(f => ({ ...f, [key]: value }))
  }

  // brandStyle helpers
  const bs = form.brandStyle ?? DEFAULT_BRAND_STYLE

  function setBrandStyle(updater: (prev: BrandStyle) => BrandStyle) {
    setForm(f => ({ ...f, brandStyle: updater(f.brandStyle ?? DEFAULT_BRAND_STYLE) }))
  }

  function setPaletteColor(id: string, patch: Partial<PaletteColor>) {
    setBrandStyle(prev => ({
      ...prev,
      palette: prev.palette.map(c => c.id === id ? { ...c, ...patch } : c),
    }))
  }

  function addPaletteColor() {
    if (bs.palette.length >= 5) return
    const id = crypto.randomUUID().slice(0, 8)
    setBrandStyle(prev => ({
      ...prev,
      palette: [...prev.palette, { id, hex: '#888888', label: 'New color', isPrimary: false }],
    }))
  }

  function removePaletteColor(id: string) {
    setBrandStyle(prev => ({
      ...prev,
      palette: prev.palette.filter(c => c.id !== id),
      // if removed color was used in textStyles, reset those to 'auto'
      textStyles: {
        title:      { ...prev.textStyles.title,      colorId: prev.textStyles.title.colorId      === id ? 'auto' : prev.textStyles.title.colorId      },
        subheading: { ...prev.textStyles.subheading, colorId: prev.textStyles.subheading.colorId === id ? 'auto' : prev.textStyles.subheading.colorId },
        body:       { ...prev.textStyles.body,       colorId: prev.textStyles.body.colorId       === id ? 'auto' : prev.textStyles.body.colorId       },
        footer:     { ...prev.textStyles.footer,     colorId: prev.textStyles.footer.colorId     === id ? 'auto' : prev.textStyles.footer.colorId     },
      },
    }))
  }

  function setPrimary(id: string) {
    setBrandStyle(prev => ({
      ...prev,
      palette: prev.palette.map(c => ({ ...c, isPrimary: c.id === id })),
    }))
  }

  function setTextStyle(role: typeof TEXT_ROLES[number]['key'], patch: Partial<BrandStyle['textStyles']['title']>) {
    setBrandStyle(prev => ({
      ...prev,
      textStyles: { ...prev.textStyles, [role]: { ...prev.textStyles[role], ...patch } },
    }))
  }

  async function handleLogoUpload(file: File) {
    setUploading(true)
    setError(null)
    try {
      const result = await api.uploadLogo(file)
      set('brandLogoPath', result.path)
      const reader = new FileReader()
      reader.onload = e => setLogoPreview(e.target?.result as string)
      reader.readAsDataURL(file)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed')
    } finally {
      setUploading(false)
    }
  }

  async function handleSave() {
    setSaving(true)
    setSaved(false)
    setError(null)
    try {
      await api.updateProfile(form)
      setSaved(true)
      setTimeout(() => setSaved(false), 2500)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto px-6 py-10 space-y-4">
        {[...Array(8)].map((_, i) => (
          <div key={i} className="h-[72px] bg-zinc-100 rounded-xl animate-pulse" />
        ))}
      </div>
    )
  }

  // color options for text style selectors
  const colorOptions = [
    { id: 'auto',  label: 'Auto',  hex: null  },
    { id: 'black', label: 'Black', hex: '#111111' },
    { id: 'white', label: 'White', hex: '#F5F0E8' },
    ...bs.palette.map(c => ({ id: c.id, label: c.label, hex: c.hex })),
  ]

  return (
    <div className="max-w-2xl mx-auto px-6 py-10">
      <div className="mb-10">
        <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-400 mb-1">Settings</p>
        <h1 className="text-[24px] font-black tracking-tight text-black">Brand Profile</h1>
        <p className="text-[13px] text-zinc-500 mt-1">
          Every agent reads this before it runs. Fill it in once.
        </p>
      </div>

      {/* ── Section 1: About ──────────────────────────────────────────────── */}
      <section className="mb-10">
        <SectionDivider label="About" />
        <div className="space-y-5">
          <Field
            label="Your Name"
            hint="Your name or org name — used in agent context, not published."
            value={form.name}
            onChange={v => set('name', v)}
            placeholder="Alex Chen / Chen Consulting"
          />
          <Field
            label="What You Do"
            hint="Your offer or product — agents stay in this niche when picking topics."
            value={form.offer}
            onChange={v => set('offer', v)}
            placeholder="AI automation tools for SMB owners"
            multiline
          />
          <Field
            label="Target Audience"
            hint="Who you're writing for — shapes vocabulary and angle."
            value={form.audience}
            onChange={v => set('audience', v)}
            placeholder="SMB owners, executives, no-code builders"
            multiline
          />
          <Field
            label="Tone of Voice"
            hint="Adjectives only. Applied to every slide and caption."
            value={form.tone}
            onChange={v => set('tone', v)}
            placeholder="Direct, confident, educational. Never fluffy."
          />
          <Field
            label="Primary Goal"
            hint="What you optimise for — agents weight this when writing copy."
            value={form.goal}
            onChange={v => set('goal', v)}
            placeholder="Saves and shares over vanity metrics"
          />
          <Field
            label="Topics to Favour"
            hint="Comma-separated. Topics Agent scores these higher."
            value={form.topicsFavor}
            onChange={v => set('topicsFavor', v)}
            placeholder="AI agents, no-code automation, SMB case studies"
          />
          <Field
            label="Topics to Avoid"
            hint="Comma-separated. Topics Agent deprioritises these."
            value={form.topicsAvoid}
            onChange={v => set('topicsAvoid', v)}
            placeholder="crypto, NFTs, general coding tutorials"
          />
        </div>
      </section>

      {/* ── Section 2: Brand Identity ──────────────────────────────────────── */}
      <section className="mb-10">
        <SectionDivider label="Brand Identity" />
        <div className="space-y-5">
          <Field
            label="Content Brand Name"
            hint="Appears on slides and in captions. Never 'Pix60'."
            value={form.brandName}
            onChange={v => set('brandName', v)}
            placeholder="Your Brand"
          />
          <Field
            label="Instagram Handle"
            hint="Used on every slide footer and CTA."
            value={form.instagramHandle}
            onChange={v => set('instagramHandle', v)}
            placeholder="@yourbrand"
          />

          {/* Logo upload */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-black mb-1.5">
              Brand Logo
            </label>
            <div className="flex items-start gap-4">
              <div
                onClick={() => fileRef.current?.click()}
                className="w-20 h-20 rounded-xl border-2 border-dashed border-zinc-200 flex items-center justify-center
                  cursor-pointer hover:border-black transition-colors overflow-hidden shrink-0 bg-zinc-50"
              >
                {logoPreview
                  ? <img src={logoPreview} alt="Logo" className="w-full h-full object-contain p-2" />
                  : <span className="text-[10px] text-zinc-400 text-center leading-snug px-1">Click to upload</span>
                }
              </div>
              <div className="flex-1">
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                  className="text-[12px] font-bold text-black border border-zinc-200 rounded-lg px-4 py-2
                    hover:border-black transition-colors disabled:opacity-40"
                >
                  {uploading ? 'Uploading…' : form.brandLogoPath ? 'Replace logo' : 'Upload logo'}
                </button>
                {form.brandLogoPath && (
                  <p className="text-[10px] text-zinc-400 mt-1.5 font-mono">{form.brandLogoPath}</p>
                )}
                <p className="text-[11px] text-zinc-400 mt-1">PNG, JPG, SVG, or WebP. Max 5 MB.</p>
                <p className="text-[11px] text-zinc-400">Saved to <code className="text-[10px]">data/profile/brand/</code></p>
              </div>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".png,.jpg,.jpeg,.svg,.webp"
              className="hidden"
              onChange={e => {
                const file = e.target.files?.[0]
                if (file) handleLogoUpload(file)
                e.target.value = ''
              }}
            />
          </div>

          {/* Language */}
          <Field
            label="Content Language"
            hint="ISO 639-1 code — en, es, pt, fr, de, etc."
            value={form.language}
            onChange={v => set('language', v)}
            placeholder="en"
          />

          {/* Topics window */}
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-black mb-1.5">
              Topics Window
            </label>
            <div className="flex gap-2">
              {[7, 30].map(days => (
                <button
                  key={days}
                  onClick={() => setForm(f => ({ ...f, topicsWindow: days }))}
                  className={`px-5 py-2 rounded-xl text-[13px] font-semibold border transition-all ${
                    form.topicsWindow === days
                      ? 'bg-black text-white border-black'
                      : 'border-zinc-200 text-zinc-500 hover:border-zinc-400'
                  }`}
                >
                  {days} days
                </button>
              ))}
            </div>
            <p className="text-[11px] text-zinc-400 mt-1.5">
              How far back the Topics page looks when showing past topics.
            </p>
          </div>
        </div>
      </section>

      {/* ── Section 3: Brand Style ─────────────────────────────────────────── */}
      <section className="mb-10">
        <SectionDivider label="Brand Style" />

        {/* Color Palette */}
        <div className="mb-8">
          <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-black mb-1.5">
            Color Palette
          </label>
          <p className="text-[11px] text-zinc-400 mb-3">
            Up to 5 brand colors. Mark one as primary — used as the slide accent.
          </p>

          <div className="space-y-2">
            {/* Base colors — non-editable */}
            {BASE_COLORS.map(c => (
              <div key={c.hex} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                <div
                  className="w-7 h-7 rounded-lg border border-zinc-200 shrink-0"
                  style={{ background: c.hex }}
                />
                <span className="text-[12px] font-mono text-zinc-400">{c.hex}</span>
                <span className="text-[12px] text-zinc-400">{c.label}</span>
                <span className="ml-auto text-[10px] font-semibold uppercase tracking-widest text-zinc-300">Base</span>
              </div>
            ))}

            {/* Editable palette rows */}
            {bs.palette.map(color => (
              <div key={color.id} className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-zinc-200">
                {/* Color swatch / picker */}
                <label className="relative cursor-pointer shrink-0">
                  <div
                    className="w-7 h-7 rounded-lg border border-zinc-200"
                    style={{ background: color.hex }}
                  />
                  <input
                    type="color"
                    value={color.hex}
                    onChange={e => setPaletteColor(color.id, { hex: e.target.value })}
                    className="absolute inset-0 opacity-0 cursor-pointer w-full h-full"
                  />
                </label>

                {/* Hex display */}
                <input
                  type="text"
                  value={color.hex}
                  onChange={e => {
                    const v = e.target.value
                    if (/^#[0-9a-fA-F]{0,6}$/.test(v)) setPaletteColor(color.id, { hex: v })
                  }}
                  className="w-[80px] text-[11px] font-mono text-black bg-transparent border-0 focus:outline-none"
                />

                {/* Label */}
                <input
                  type="text"
                  value={color.label}
                  onChange={e => setPaletteColor(color.id, { label: e.target.value })}
                  placeholder="Label"
                  className="flex-1 text-[12px] text-black bg-transparent border-0 focus:outline-none placeholder:text-zinc-300 min-w-0"
                />

                {/* Primary toggle */}
                <button
                  onClick={() => setPrimary(color.id)}
                  title="Set as primary accent"
                  className={`text-[10px] font-bold uppercase tracking-widest px-2 py-1 rounded-md transition-all shrink-0 ${
                    color.isPrimary
                      ? 'bg-black text-white'
                      : 'text-zinc-400 hover:text-black border border-zinc-200 hover:border-black'
                  }`}
                >
                  {color.isPrimary ? 'Primary' : 'Set primary'}
                </button>

                {/* Delete */}
                <button
                  onClick={() => removePaletteColor(color.id)}
                  className="text-zinc-300 hover:text-red-400 transition-colors text-[14px] shrink-0 leading-none"
                  title="Remove"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          {bs.palette.length < 5 && (
            <button
              onClick={addPaletteColor}
              className="mt-2 text-[12px] font-semibold text-zinc-400 hover:text-black transition-colors flex items-center gap-1.5"
            >
              <span className="text-[16px] leading-none">+</span>
              Add color
            </button>
          )}
        </div>

        {/* Text Styles */}
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-[0.1em] text-black mb-1.5">
            Text Styles
          </label>
          <p className="text-[11px] text-zinc-400 mb-3">
            Font, size, and color for each text role on the slide.
          </p>

          <div className="space-y-2">
            {/* Header row */}
            <div className="grid grid-cols-[120px_1fr_72px_1fr] gap-2 px-3">
              {['Role', 'Font', 'Size', 'Color'].map(h => (
                <span key={h} className="text-[10px] font-bold uppercase tracking-widest text-zinc-400">{h}</span>
              ))}
            </div>

            {TEXT_ROLES.map(({ key, label }) => {
              const ts = bs.textStyles[key]
              return (
                <div key={key} className="grid grid-cols-[120px_1fr_72px_1fr] gap-2 items-center px-3 py-2.5 rounded-xl border border-zinc-100 hover:border-zinc-200 transition-colors">
                  {/* Role label */}
                  <span className="text-[12px] font-semibold text-black">{label}</span>

                  {/* Font dropdown */}
                  <select
                    value={ts.font}
                    onChange={e => setTextStyle(key, { font: e.target.value })}
                    className="text-[11px] text-black bg-white border border-zinc-200 rounded-lg px-2 py-1.5
                      focus:outline-none focus:border-black transition-colors cursor-pointer"
                  >
                    {FONT_OPTIONS.map(f => (
                      <option key={f.value} value={f.value}>{f.label}</option>
                    ))}
                  </select>

                  {/* Size input */}
                  <input
                    type="number"
                    value={ts.size}
                    min={8}
                    max={200}
                    onChange={e => setTextStyle(key, { size: Number(e.target.value) })}
                    className="text-[11px] text-black bg-white border border-zinc-200 rounded-lg px-2 py-1.5
                      focus:outline-none focus:border-black transition-colors w-full text-center"
                  />

                  {/* Color selector */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {colorOptions.map(opt => (
                      <button
                        key={opt.id}
                        onClick={() => setTextStyle(key, { colorId: opt.id })}
                        title={opt.label}
                        className={`flex items-center gap-1 text-[10px] font-semibold px-1.5 py-1 rounded-md transition-all
                          ${ts.colorId === opt.id
                            ? 'bg-black text-white'
                            : 'text-zinc-400 hover:text-black border border-zinc-200 hover:border-black'
                          }`}
                      >
                        {opt.hex && (
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block border border-black/10 shrink-0"
                            style={{ background: opt.hex }}
                          />
                        )}
                        {opt.id === 'auto' ? 'Auto' : opt.id === 'black' ? '■' : opt.id === 'white' ? '□' : opt.label.slice(0, 6)}
                      </button>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <p className="text-[11px] text-zinc-400 mt-2">
            Auto = fg-aware (respects slide background). Palette colors appear after you add them above.
          </p>
        </div>
      </section>

      {error && <p className="text-[12px] text-red-500 font-medium mb-4">{error}</p>}

      <div className="flex items-center gap-3 pt-2 border-t border-zinc-100">
        <button
          onClick={handleSave}
          disabled={saving}
          className="px-7 py-2.5 bg-black text-white text-[13px] font-bold rounded-full
            hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {saving ? 'Saving…' : 'Save Profile'}
        </button>
        {saved && <span className="text-[12px] font-semibold text-black">Saved.</span>}
      </div>
    </div>
  )
}
