import type { LintFinding } from '../types/payload';

export function buildFixPrompt(findings: LintFinding[]): string {
  const findingLines = findings.flatMap((finding, index) => [
    `${index + 1}. Rule ID: ${finding.rule}`,
    `   Tool name: ${finding.toolName ?? 'Not specified'}`,
    `   Path: ${finding.path ?? 'Not specified'}`,
    `   Message: ${finding.message}`,
  ]);
  return [
    'Review these MCP payload lint findings and suggest the smallest safe fix.',
    'Preserve backward compatibility for existing callers. Do not remove or rename tools or properties, narrow accepted inputs, or make optional properties required.',
    '',
    ...findingLines,
    '',
    'Return an actionable patch or recommendation and note any compatibility risks.',
  ].join('\n');
}
