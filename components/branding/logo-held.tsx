/** OI-W160-13: a public tenant page with no logo on file is held, not published bare. The reason names the owner's next step. */
export function LogoHeld({ unreadable = false }: { unreadable?: boolean }) {
  return (
    <main className="mx-auto max-w-md px-6 py-24 text-center">
      <h1 className="text-lg font-semibold">This page is on hold</h1>
      <p className="mt-2 text-sm">{unreadable ? "If this is your page: your logo file can't be read. Re-upload your logo under Settings, Branding so we can verify it." : "If this is your page: add your logo under Settings, Branding."}</p>
    </main>
  )
}
