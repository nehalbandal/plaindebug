export default function App() {
  return (
    <main className="home-shell">
      <p className="home-eyebrow">FOR AI DEVELOPERS</p>
      <h1>PlainDebug</h1>
      <p className="home-intro">
        Catch tool definition changes that break your AI app, and strip secrets from debugging data
        before you share it. Runs in your browser. No uploads, no account.
      </p>
      <section className="tool-grid" aria-label="Available tools">
        <a className="tool-card" href="/schema-diff/">
          <span className="tool-title">Did my tool change break callers?</span>
          <span className="tool-description">Paste old and new definitions in MCP, OpenAI or Anthropic format. See what breaks.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Compare schemas <span aria-hidden="true">→</span></span>
          </div>
        </a>
        <a className="tool-card" href="/mcp-inspector/">
          <span className="tool-title">Is this payload failing or leaking?</span>
          <span className="tool-description">Paste a tool call, log or trace as JSON. Mask secrets, check MCP structure, copy a fix prompt.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Inspect payload <span aria-hidden="true">→</span></span>
          </div>
        </a>
      </section>
    </main>
  );
}
