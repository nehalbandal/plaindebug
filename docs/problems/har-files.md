# HAR files

**A HAR file is a recording of everything a browser sent and received. Support teams ask for one, and it can hold enough to log in as you.**

## The setup

When a website or a login fails, support often asks: "Please send us a HAR file." You open the browser's developer tools, repeat the problem and save the recording. MCP servers and AI apps that log in through a browser are debugged in the same way.

## The problem

The recording holds the login itself, not only the error. Some of it is easy to miss:

- **Login codes in web addresses.** After a login, the browser is sent to an address such as `/callback?code=…`.
- **Session IDs** in headers such as `Mcp-Session-Id`. Whoever has the ID can often continue your session.
- **Company logins (SAML).** One long value in a form says who you are.
- **Answers saved as base64.** This way of writing data looks like random letters, but anyone can turn it back into text. A search for your email finds nothing, although it is there.

**A real case:** in 2023, attackers got into Okta's support system and found HAR files that customers had sent. They used the sessions in them to [take over the sessions of five customers](https://sec.okta.com/articles/2023/11/unauthorized-access-oktas-support-case-management-system-root-cause/).

Chrome now [leaves out cookies and authorization headers](https://chromium.googlesource.com/devtools/devtools-frontend/+/acd96a60464188fbf7c4476ec883ec65bba3dfdf) unless you ask for them. That helps, but the four places above are neither.

**How strong is this evidence?** The danger is well documented. Whether people want our tool for it is not known yet.

## What PlainDebug does

Open the file in the [Redactor](https://plaindebug.com/redact/), or run `npx @plaindebug/cli redact recording.har --out recording.cleaned.har`. On top of the [usual redaction](unsafe-sharing.md), it:

- hides login codes, session IDs, SAML data and one-time codes in addresses, headers, forms and pages
- reads values as they are written inside a web address, such as `maya%40example.com`
- turns base64 back into text, and cleans that
- takes out pictures and other content it cannot look into, and leaves a label such as `[CONTENT_1]`

The result is still a HAR file. The same value has the same label everywhere, so you can still follow a login code from the address to the request that used it.

## What it does not do

- **It can't promise that nothing is left.** It misses names, street addresses, and secrets in the path of an address, such as `/reset/a1b2c3`. Read the result before you share it.
- **It hides too much in program code.** A line of JavaScript such as `token=getToken()` can lose a piece. The recorded requests stay readable.
- **It is not a viewer.** To look at a recording, open it in the browser's developer tools.
