export default function App() {
  return (
    <main className="home-shell">
      <p className="home-eyebrow">LOCAL-FIRST ENGINEERING UTILITIES</p>
      <h1>Agent DevTools</h1>
      <p className="home-intro">Inspect and improve AI-agent workflows with tools that keep your data on your machine.</p>
      <section className="tool-grid" aria-label="Available tools">
        <a className="tool-card" href="/schema-diff/">
          <span className="tool-title">Schema Diff &amp; Redactor</span>
          <span className="tool-description">Compare MCP tool contracts, catch breaking changes, and safely redact sensitive payloads locally.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Open schema diff <span aria-hidden="true">→</span></span>
          </div>
        </a>
        <a className="tool-card" href="/mcp-inspector/">
          <span className="tool-title">MCP Payload Inspector</span>
          <span className="tool-description">Validate JSON structure, inspect tool schemas, check formatting noise, and minify payloads locally.</span>
          <div className="tool-card-actions">
            <span className="tool-link">Open inspector <span aria-hidden="true">→</span></span>
          </div>
        </a>
      </section>
    </main>
  );
}
