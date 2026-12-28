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
