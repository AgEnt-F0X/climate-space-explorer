/**
 * App shell. The explorer layout (control strip, chart canvas, intelligence panel)
 * is assembled here in Phase 2.
 */
export function App() {
  return (
    <main className="mx-auto flex min-h-screen max-w-[1600px] flex-col p-4 lg:p-6">
      <header className="flex items-center gap-3">
        <span className="inline-block h-3 w-3 rounded-full bg-accent" aria-hidden="true" />
        <h1 className="text-lg font-semibold tracking-tight text-ink">Climate &times; Space Data Explorer</h1>
      </header>
      <p className="mt-6 text-sm text-muted">Scaffold ready. The explorer UI arrives in Phase 2.</p>
    </main>
  );
}
