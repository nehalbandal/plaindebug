export type PayloadMode = 'auto' | 'definitions' | 'runtime';

export type LintSeverity = 'info' | 'warn' | 'error';

export interface LintFinding {
  id: string;
  rule: string;
  severity: LintSeverity;
  toolName?: string;
  path?: string;
  message: string;
  estimatedTokenImpact: number;
}

export interface FieldBreakdown {
  path: string;
  tokens: number;
  bytes: number;
}

export interface ToolAttribution {
  name: string;
  totalTokens: number;
  totalBytes: number;
  descriptionTokens: number;
  schemaTokens: number;
  overheadTokens: number;
  sharePct: number;
  fields: FieldBreakdown[];
}

export type TokenCategory =
  | 'tool_descriptions'
  | 'param_descriptions'
  | 'enums'
  | 'names_and_keys'
  | 'structure_overhead';

export interface CategoryBreakdown {
  category: TokenCategory;
  label: string;
  tokens: number;
  sharePct: number;
}

export interface AnalysisResult {
  format:
    | 'mcp_tools_list'
    | 'openai_tools'
    | 'anthropic_tools'
    | 'mcp_tool_call_result'
    | 'raw_json';
  mode: 'definitions' | 'runtime';
  runtimeSummary?: {
    contentItemCount: number;
    repeatedRowArrays: number;
    inlineBlobCount: number;
    estimatedPaginationSavingsTokens: number;
    largestUniformRowArray?: {
      path: string;
      totalRows: number;
      estimatedArrayTokens: number;
    };
  };
  totalTokens: number;
  rawPayloadTokens: number;
  totalBytes: number;
  minifiedTokens: number;
  minifiedBytes: number;
  whitespaceSavingsTokens: number;
  verifiedOuterWhitespaceDelta: number;
  toolCount: number;
  durationMs: number;
  tools: ToolAttribution[];
  lintFindings: LintFinding[];
  categoryBreakdown: CategoryBreakdown[];
  payloadBytes: number;
}

export interface WorkerRequest {
  id: number;
  rawJson: string;
  payloadMode?: PayloadMode;
}

export interface WorkerResponse {
  type: 'analysis-result';
  id: number;
  ok: boolean;
  error?: string;
  result?: AnalysisResult;
}
