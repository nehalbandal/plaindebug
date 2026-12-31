import { WhyDialog } from './WhyDialog';

const groups: { badge: string; style: string; result: string; examples: string[] }[] = [
  {
    badge: 'Breaking',
    style: 'breaking',
    result: 'Can break apps that work today. Fails the pull request check.',
    examples: [
      'A tool or field is removed or renamed',
      'An input becomes required, accepts fewer values or gets a stricter limit',
      'A result, or the shape an AI must answer in, no longer guarantees something it did before',
      'A tool may now change data, or is no longer safe to run twice',
      'A schema is written in a way that makes apps refuse the whole tool list',
    ],
  },
  {
    badge: 'Additive',
    style: 'additive',
    result: 'Something new is offered or allowed. Does not fail the check.',
    examples: ['A new tool or optional input', 'An input accepts more values'],
  },
  {
    badge: 'Metadata',
    style: 'metadata',
    result: 'Look at these yourself. Does not fail the check.',
    examples: ['A reworded description, with the changed words marked', 'Any change our rules do not judge'],
  },
  {
    badge: 'Warning',
    style: 'provider',
    result: 'Shown only when we find one. Does not fail the check.',
    examples: [
      'Anthropic or OpenAI is likely to refuse a tool in the new list',
      'The new list has characters that people cannot see but an AI can read',
      'Either list is only one page of a longer one',
    ],
  },
];

/** Keep in step with docs/DIFF_RULES.md: a new kind of check belongs here, a new rule usually not. */
export function WhatWeCheck() {
  return (
    <WhyDialog title="What we check" label="What we check">
      <p>We compare the two files using fixed rules, so the same files and settings always give the same result.</p>
      <ul className="check-groups">
        {groups.map(({ badge, style, result, examples }) => (
          <li key={badge}>
            <span className={`change-badge ${style}`}>{badge}</span>
            <div>
              <strong>{result}</strong>
              <ul>{examples.map((example) => <li key={example}>{example}</li>)}</ul>
            </div>
          </li>
        ))}
      </ul>
      <h3>Test one real example</h3>
      <p>
        Open the question below the list of changes and paste one real tool call or AI answer. You see whether it
        fits the old and the new version. It shows one case, so it does not replace the list of changes.
      </p>
      <h3>What we cannot tell you</h3>
      <p>No changes found does not mean that everything is safe. We do not check:</p>
      <ul>
        <li>What your tools actually do or return, or what an AI will answer next</li>
        <li>Whether a new description makes an AI choose better or worse</li>
        <li>Rules kept behind a link to another file</li>
      </ul>
      <p className="check-more"><a href="/learn/contract-diffs/">Learn more about breaking changes →</a></p>
    </WhyDialog>
  );
}
