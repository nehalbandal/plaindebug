export default function App() {
  return (
    <main className="home-shell">
      <p className="home-eyebrow">FOR MCP SERVER DEVELOPERS</p>
      <h1>Agent DevTools</h1>
      <p className="home-intro">
        Catch breaking MCP tool changes and strip secrets from payloads before you share them.
        Runs in your browser. No uploads, no account.
      </p>
      <section className="tool-grid" aria-label="Available tools">
        <a className="tool-card" href="/schema-diff/">
          <span className="tool-title">Did my <code>tools/list</code> change break callers?</span>
          <span className="tool-description">Paste old and new. See what breaks.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Compare schemas <span aria-hidden="true">→</span></span>
          </div>
        </a>
        <a className="tool-card" href="/mcp-inspector/">
          <span className="tool-title">Why is this <code>tools/call</code> payload failing or leaking?</span>
          <span className="tool-description">Check structure, mask secrets, copy a fix prompt.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Inspect payload <span aria-hidden="true">→</span></span>
          </div>
        </a>
      </section>
    </main>
  );
}
