export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

export type ChangeCategory = 'breaking' | 'additive' | 'metadata';

export interface DiffChange {
  id: string;
  category: ChangeCategory;
  path: string;
  title: string;
  before?: JsonValue;
  after?: JsonValue;
}

export type ProviderRule = 'root-union' | 'tool-name' | 'too-many-tools' | 'duplicate-name' | 'property-key';

export interface ProviderFinding {
  /** Missing when the problem is the whole list. */
  tool?: string;
  detail?: string;
  /** Set only when a baseline was given. */
  isNew?: boolean;
}

export interface ProviderWarning {
  rule: ProviderRule;
  /** Providers likely to refuse the tools. */
  providers: string[];
  problem: string;
  fix: string;
  /** Whether the provider documents the rule, or it is known only from refused requests. */
  basis: 'documented' | 'reported';
  sources: string[];
  /** The date the sources were last read. */
  checked: string;
  findings: ProviderFinding[];
}

export type RedactionCategory =
  | 'Sensitive field'
  | 'Bearer token'
  | 'API key'
  | 'Private key'
  | 'Cookie'
  | 'URL credential'
  | 'Email'
  | 'IPv4 address'
  | 'UUID'
  | 'US SSN'
  | 'Phone number';

export interface RedactionHit {
  category: RedactionCategory;
  count: number;
}

export interface RedactionOptions {
  includePii: boolean;
}

export interface RedactionResult<T> {
  value: T;
  count: number;
  hits: RedactionHit[];
}
