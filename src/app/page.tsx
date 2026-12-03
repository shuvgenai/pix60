import { redirect } from 'next/navigation'

// Pix60 opens straight on the dashboard. A server install asks for its admin password first.
export default function HomePage() {
  redirect('/dashboard')
}
