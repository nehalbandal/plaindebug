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
  /** Set when a key such as `password` says that the values are secret. See `redactChange`. */
  sensitive?: true;
}

/**
 * The oldest MCP version that the apps using the tools support. `2025-11-25` also stands for
 * every older version. No other versions differ in how we judge a change.
 */
export type McpVersion = '2025-11-25' | '2026-07-28';

export interface DiffOptions {
  /** Default: `2025-11-25`. */
  mcpVersion?: McpVersion;
  /**
   * Judge plain JSON Schemas as the shape an AI must answer in, not as an input. A provider's
   * request format, such as OpenAI's `response_format`, is recognised without this.
   */
  responseSchema?: boolean;
}

/** What two compared files hold. See `findSchemaRole`. */
export type SchemaRole = 'response' | 'tools' | 'unclear' | 'other';

export interface ExampleOptions {
  /** The same as in `DiffOptions`. */
  responseSchema?: boolean;
  /** The tool that plain arguments are for. A saved tool call names its tool itself. */
  tool?: string;
}

export interface ExampleProblem {
  /** Where in the example. Empty for the whole of it. */
  path: string;
  message: string;
}

/** How a real example compares with one version of a schema. */
export interface ExampleFit {
  problems: ExampleProblem[];
  /** Fields the schema allows but does not describe, so the reader can ignore them. */
  ignored: string[];
  /** Missing required fields that have a default. JSON Schema leaves open who fills it in. */
  defaulted: string[];
  /** Schema keywords that we did not check. */
  unchecked: string[];
}

/** The result of `checkExample`. */
export type ExampleCheck =
  | { status: 'cannot-check'; reason: string }
  /** The example does not say which tool it is for. */
  | { status: 'choose-tool'; tools: string[] }
  | {
    status: 'checked';
    kind: 'call' | 'answer';
    tool?: string;
    /** The tools to choose from, when the example did not name one. */
    tools?: string[];
    /** Missing when that file does not have the tool or the schema. */
    before?: ExampleFit;
    after?: ExampleFit;
  };

/** One of the two compared files. */
export type ToolListSide = 'baseline' | 'candidate';

/** A piece of a text comparison. See `compareText`. */
export interface TextPart {
  kind: 'same' | 'removed' | 'added';
  text: string;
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

export interface HiddenCharacters {
  /** Where the text is. Hidden characters in the path itself are written as codes. */
  path: string;
  characters: { kind: string; count: number }[];
  /** Each different character found, such as U+200B. */
  codes: string[];
  /** What the characters spell, when they are tag characters. */
  message?: string;
  /** The whole text, with hidden characters written as codes. */
  text: string;
  /** Set only when a baseline was given. */
  isNew?: boolean;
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
  | 'User name'
  | 'Phone number'
  /** A picture or other content in a HAR file, taken out because we cannot look inside. */
  | 'Unreadable content';

export interface RedactionHit {
  category: RedactionCategory;
  count: number;
}

/** What was hidden of one kind. It never holds the values themselves. */
export interface HiddenGroup {
  category: RedactionCategory;
  /** How many places were changed. */
  count: number;
  /** How many different values those were. */
  different: number;
  /** The first few lines of the cleaned text where this kind was hidden. */
  lines: number[];
}

export interface CleanedText {
  /** `text` when at least one line is not JSON. Secrets are then harder to recognise by name. */
  format: 'json' | 'jsonl' | 'har' | 'text';
  text: string;
  lineCount: number;
  count: number;
  hidden: HiddenGroup[];
}

export interface RedactionOptions {
  includePii: boolean;
}

export interface RedactionResult<T> {
  value: T;
  count: number;
  hits: RedactionHit[];
}
