export default function App() {
  return (
    <main className="home-shell">
      <p className="home-eyebrow">FOR AI DEVELOPERS</p>
      <h1>PlainDebug</h1>
      <p className="home-intro">
        Catch changes to tools and AI response schemas that break your app, and strip secrets from debugging data
        before you share it.
      </p>
      <ul className="home-trust" aria-label="Privacy">
        <li>Runs in your browser</li>
        <li>Nothing is uploaded</li>
        <li>No account</li>
      </ul>
      <section className="tool-grid" aria-label="Available tools">
        <a className="tool-card" href="/schema-diff/">
          <span className="tool-title">Did my schema change break something?</span>
          <span className="tool-description">Paste the old and new version of your tools (MCP, OpenAI, Anthropic) or of the schema an AI answers in. See what breaks.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Compare schemas <span aria-hidden="true">→</span></span>
          </div>
        </a>
        <a className="tool-card" href="/mcp-inspector/">
          <span className="tool-title">Why is this tool call failing?</span>
          <span className="tool-description">Paste a tool call or tool definitions as JSON. Find broken JSON, check MCP structure, copy a fix prompt.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Inspect payload <span aria-hidden="true">→</span></span>
          </div>
        </a>
        <a className="tool-card" href="/redact/">
          <span className="tool-title">Is this log safe to share?</span>
          <span className="tool-description">Paste or open a log, AI session file, HAR file or JSON. Hide secrets and personal data before you share it.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Clean a file <span aria-hidden="true">→</span></span>
          </div>
        </a>
      </section>
    </main>
  );
}
