import { isOutputPath } from './analysis.ts';
import type { ChangeCategory, DiffChange } from './types.ts';

const canBeRejected = 'Calls that worked before can now be rejected.';
const stillAccepted = 'Calls that worked before are still accepted.';
const unexpectedResult = 'Code that reads the result may get something it does not expect.';
const narrowerResult = 'Results are more limited than before, so code that reads them should still work.';

const wording = /^(Description changed|Key (added|removed): description$)/;

// Matched against the start of the title, which analysis.ts writes. The first match wins.
const byTitle: [title: RegExp, input: string, output?: string][] = [
  [/^Tool removed/, 'Calls to this tool will fail.'],
  [/^Tool added/, 'Existing calls are not affected, but an AI may now pick this tool instead of another.'],
  [/^Tool no longer read-only/, 'An app may be running this tool without asking first, because it was marked as only reading.'],
  [/^Tool may now be destructive/, 'An app may be running this tool without asking first, because it was marked as not destructive.'],
  [/^Tool no longer idempotent/, 'An app may still retry this tool after a failure, and so do the same thing twice.'],
  [/^Tool now claims to be idempotent/, 'Apps may now retry this tool by themselves. Check that repeating a call is safe.'],
  [/^Tool now claims/, 'Apps may now run this tool without asking first. Check that the claim is true.'],
  [/^Response schema removed/, 'Nothing tells the AI any more what shape to answer in, so code that reads the answer can fail.'],
  [/^Response schema added/, 'The AI must now answer in this shape. Check that the code reading the answer expects it.'],
  [/^Schema no longer enforced/, 'Without strict: true, the AI may answer in a different shape than the schema says.'],
  [/^Schema now enforced/, 'With strict: true, the AI is held to the schema.'],
  [/^Input schema removed/, 'Nothing says any more what to send to this tool.'],
  [/^Output schema removed/, 'Nothing says any more what this tool returns.'],
  [/^Input schema without/, 'Apps can reject the whole tool list, not only this tool. MCP requires type: "object" at the top level.'],
  [/^Output schema without.*saved over/, 'Apps on MCP 2025-11-25 or older can refuse the whole tool list. Your server may send them a different version: save the list again over 2025-11-25 to check.'],
  [/^Output schema without/, 'Apps on MCP 2025-11-25 or older can refuse the whole tool list. If all apps that use it support 2026-07-28, set that as the MCP version (--mcp-version in the CLI).'],
  [/^Property removed/, 'Calls that still send it can be rejected, or the value ignored.', 'Code that reads this field will no longer find it.'],
  [/^(Required property added|Newly required) with default/, 'Existing calls can still leave it out, because it has a default.'],
  [/^(Required property added|Newly required)/, 'Calls that do not send it can now be rejected.'],
  [/^Default removed/, 'Calls that relied on the default must now send a value.'],
  [/^No longer required/, 'Calls can now leave it out.'],
  [/^Optional property added/, 'Existing calls still work without it.'],
  [/^Output property added where/, 'Apps that check results against the old schema will reject the new field.'],
  [/^Output property added/, 'Code that does not know this field can ignore it.'],
  [/^No longer guaranteed/, 'Code that expects this field in every result can fail.'],
  [/^Now guaranteed/, 'Code can now rely on this field being there.'],
  [/^Enum value removed/, 'Calls that use this value can now be rejected.', narrowerResult],
  [/^Enum value added/, stillAccepted, 'Code that handles only the old values may not expect this one.'],
  [/^Extra properties (no longer allowed|now restricted)/, 'Calls that send extra fields can now be rejected.'],
  [/^Extra properties/, 'An AI can now send a made-up field without getting an error.'],
  [/^Output (type|option)s? (narrowed|now guaranteed|restricted|removed)/, narrowerResult],
  [/^Output (type|option)/, unexpectedResult],
  [/^(Accepted (type|option)s? (narrowed|restricted|removed)|Allowed values restricted|Limit (added|tightened))/, canBeRejected, narrowerResult],
  [/^(Accepted (type|option)|Allowed values|Limit)/, stillAccepted, unexpectedResult],
  [wording, 'An AI reads this text to decide when and how to use the tool.'],
];

const byCategory: Record<ChangeCategory, string> = {
  breaking: 'Something that worked before can now fail.',
  additive: 'What worked before should still work.',
  metadata: 'Our rules do not judge this change, so check it yourself.',
};

/** Says in one sentence why a change matters. It never repeats names or values from the change. */
export function explainChange(change: DiffChange): string {
  const match = byTitle.find(([title]) => title.test(change.title));
  if (!match) return byCategory[change.category];
  const [title, input, output] = match;
  if (title === wording && /^response(Schema|Format)\b/.test(change.path)) {
    return 'The AI reads this text to decide what to write in its answer.';
  }
  return output && isOutputPath(change.path.split('.')) ? output : input;
}
