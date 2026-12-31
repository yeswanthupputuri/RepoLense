import type {
  SecurityFinding,
  SecurityScanReport,
  SecuritySeverity,
} from '../../shared/types/repo.ts';

const OSV_QUERY_BATCH_URL = 'https://api.osv.dev/v1/querybatch';
const OSV_VULN_BASE_URL = 'https://api.osv.dev/v1/vulns/';
const MAX_OSV_QUERIES = 1000;
const MAX_OSV_DETAIL_FETCHES = 48;
const MAX_CODE_FINDINGS_PER_RULE_PER_FILE = 3;
const MAX_TOTAL_FINDINGS = 250;
const MAX_LINE_SCAN_LENGTH = 1800;

const SEVERITY_ORDER: Record<SecuritySeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

interface CodeRule {
  id: string;
  severity: SecuritySeverity;
  category: string;
  title: string;
  explanation: string;
  extensions: string[] | 'all';
  pattern: RegExp;
  excludePattern?: RegExp;
}

interface SecretRule {
  id: string;
  severity: SecuritySeverity;
  category: string;
  title: string;
  explanation: string;
  pattern: RegExp;
  secretGroup?: number;
}

interface ParsedDependency {
  name: string;
  version: string;
  ecosystem: string;
  file: string;
  line?: number;
}

const JS_TS_EXTS = ['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.astro'];
const PY_EXTS = ['.py', '.pyw'];
const GO_EXTS = ['.go'];
const JAVA_KT_EXTS = ['.java', '.kt', '.kts', '.scala', '.groovy'];
const RUBY_EXTS = ['.rb', '.erb', '.rake'];
const PHP_EXTS = ['.php', '.phtml'];
const C_CPP_EXTS = ['.c', '.h', '.cc', '.cpp', '.cxx', '.hpp', '.hh'];
const CS_EXTS = ['.cs', '.cshtml', '.razor'];
const RUST_EXTS = ['.rs'];
const SWIFT_DART_EXTS = ['.swift', '.dart'];
const SHELL_EXTS = ['.sh', '.bash', '.zsh'];
const HTML_EXTS = ['.html', '.htm', '.xml', '.svg', '.jsp', '.ejs', '.hbs'];
const INFRA_EXTS = ['.yml', '.yaml', '.tf', '.hcl', '.toml', '.ini', '.conf'];

const CODE_RULES: CodeRule[] = [
  // --- Command & Shell Injection (All major languages) ---
  {
    id: 'code-cmd-js',
    severity: 'critical',
    category: 'Command Injection',
    title: 'Dynamic shell command execution',
    explanation: 'Passes dynamically interpolated or concatenated input to a shell execution call, allowing untrusted strings to inject arbitrary OS commands.',
    extensions: JS_TS_EXTS,
    pattern: /\b(?:child_process\.)?(?:exec|execSync)\s*\(\s*(?:`[^`]*\$\{|['"][^'"]*['"]\s*\+|\w+\s*\+)/,
    excludePattern: /(?:re|reg|regex|pattern|matcher?)\.exec\s*\(/i,
  },
  {
    id: 'code-cmd-js-regex-safe',
    severity: 'high',
    category: 'Command Injection',
    title: 'Shell mode enabled in process spawn',
    explanation: 'Runs an external process through a system shell with shell: true, which causes arguments containing shell metacharacters to be interpreted as commands.',
    extensions: JS_TS_EXTS,
    pattern: /\b(?:spawn|spawnSync|execFile|execFileSync)\s*\([\s\S]{0,160}shell\s*:\s*true/,
  },
  {
    id: 'code-cmd-py',
    severity: 'critical',
    category: 'Command Injection',
    title: 'Subprocess invoked with shell=True',
    explanation: 'Executes a subprocess through a system shell, allowing untrusted input embedded in the command string to execute arbitrary OS commands.',
    extensions: PY_EXTS,
    pattern: /\bsubprocess\.(?:run|Popen|call|check_output|check_call)\s*\([^)]*shell\s*=\s*True/,
  },
  {
    id: 'code-cmd-py-os',
    severity: 'high',
    category: 'Command Injection',
    title: 'OS shell command execution',
    explanation: 'Invokes os.system or os.popen directly via the shell, exposing command execution if external input reaches the command string.',
    extensions: PY_EXTS,
    pattern: /\bos\.(?:system|popen)\s*\(/,
  },
  {
    id: 'code-cmd-go',
    severity: 'high',
    category: 'Command Injection',
    title: 'Shell command invoked via exec.Command',
    explanation: 'Spawns a shell interpreter (sh/bash/cmd) with a constructed command string, allowing injected metacharacters to alter command execution.',
    extensions: GO_EXTS,
    pattern: /\bexec\.Command(?:Context)?\s*\([^)]*["'](?:sh|bash|zsh|cmd|powershell)(?:\.exe)?["']\s*,\s*["']-c["']/,
  },
  {
    id: 'code-cmd-java',
    severity: 'high',
    category: 'Command Injection',
    title: 'OS command execution via Runtime.exec',
    explanation: 'Passes a command string directly to Runtime.getRuntime().exec, which can lead to command injection when constructed from external data.',
    extensions: JAVA_KT_EXTS,
    pattern: /\bRuntime\.getRuntime\(\)\.exec\s*\(/,
  },
  {
    id: 'code-cmd-php',
    severity: 'critical',
    category: 'Command Injection',
    title: 'Direct PHP shell execution function',
    explanation: 'Calls a PHP OS command execution function that runs arbitrary system commands when user-controlled values reach its argument.',
    extensions: PHP_EXTS,
    pattern: /\b(?:shell_exec|passthru|system|exec|popen|proc_open)\s*\(\s*.*?\$/,
  },
  {
    id: 'code-cmd-ruby',
    severity: 'high',
    category: 'Command Injection',
    title: 'Dynamic shell execution in Ruby',
    explanation: 'Interpolates variables into a shell execution call, allowing untrusted strings to inject additional shell commands.',
    extensions: RUBY_EXTS,
    pattern: /\b(?:system|exec|IO\.popen|Open3\.capture[23]?)\s*\(\s*["'][^"']*#\{/,
  },
  {
    id: 'code-cmd-cs',
    severity: 'high',
    category: 'Command Injection',
    title: 'Process launched through shell',
    explanation: 'Starts an external OS process with UseShellExecute enabled or a dynamic command string, increasing exposure to command injection.',
    extensions: CS_EXTS,
    pattern: /\bProcess\.Start\s*\(|\bUseShellExecute\s*=\s*true/,
  },
  {
    id: 'code-cmd-c',
    severity: 'high',
    category: 'Command Injection',
    title: 'C/C++ system or popen call',
    explanation: 'Invokes the system shell directly from native code, risking arbitrary command execution if dynamic input is passed.',
    extensions: C_CPP_EXTS,
    pattern: /\b(?:system|popen)\s*\(/,
  },
  {
    id: 'code-cmd-shell',
    severity: 'high',
    category: 'Command Injection',
    title: 'Shell eval with variable expansion',
    explanation: 'Passes expanded variables to eval inside a shell script, allowing crafted values to execute unintended commands.',
    extensions: SHELL_EXTS,
    pattern: /\beval\s+["']?\$[\w{]/,
  },

  // --- SQL Injection (All major languages) ---
  {
    id: 'code-sqli-generic',
    severity: 'high',
    category: 'SQL Injection',
    title: 'SQL query built with string interpolation',
    explanation: 'Constructs a SQL statement by concatenating or interpolating variables directly into query text, which can alter query logic if input is untrusted.',
    extensions: [...JS_TS_EXTS, ...PY_EXTS, ...GO_EXTS, ...JAVA_KT_EXTS, ...PHP_EXTS, ...RUBY_EXTS, ...CS_EXTS, ...RUST_EXTS],
    pattern: /(?:SELECT|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b[^\n;]{0,120}(?:\$\{[^}]+\}|#\{[^}]+\}|['"]\s*\+\s*\w+|\.\s*\$\w+|\.format\s*\(|%\s*\(?[a-zA-Z_])/,
    excludePattern: /console\.|logger\.|log\.|print\(/,
  },
  {
    id: 'code-sqli-go-fmt',
    severity: 'high',
    category: 'SQL Injection',
    title: 'SQL query formatted with fmt.Sprintf',
    explanation: 'Builds a SQL query string using fmt.Sprintf instead of bound parameters, allowing untrusted arguments to inject SQL syntax.',
    extensions: GO_EXTS,
    pattern: /\bfmt\.Sprintf\s*\(\s*["'`](?:SELECT|INSERT|UPDATE|DELETE)\b/i,
  },

  // --- Cross-Site Scripting / Unsafe HTML Rendering ---
  {
    id: 'code-xss-react',
    severity: 'medium',
    category: 'XSS',
    title: 'Raw HTML injection via dangerouslySetInnerHTML',
    explanation: 'Renders unescaped HTML directly into the DOM, enabling script execution if unsanitized or external markup is supplied.',
    extensions: JS_TS_EXTS,
    pattern: /\bdangerouslySetInnerHTML\s*=/,
  },
  {
    id: 'code-xss-dom',
    severity: 'medium',
    category: 'XSS',
    title: 'Direct HTML DOM sink assignment',
    explanation: 'Writes raw markup into an executable DOM sink (innerHTML, outerHTML, or document.write), which executes injected scripts if input is untrusted.',
    extensions: [...JS_TS_EXTS, ...HTML_EXTS],
    pattern: /\.(?:innerHTML|outerHTML)\s*=|\bdocument\.write(?:ln)?\s*\(/,
    excludePattern: /=\s*['"`]\s*['"`]/,
  },
  {
    id: 'code-xss-vue',
    severity: 'medium',
    category: 'XSS',
    title: 'Unescaped template markup directive',
    explanation: 'Injects raw HTML into the rendered template via v-html or @html, risking cross-site scripting when given untrusted content.',
    extensions: ['.vue', '.svelte', '.html', '.htm'],
    pattern: /\bv-html\s*=|\{@html\b/,
  },
  {
    id: 'code-xss-py',
    severity: 'medium',
    category: 'XSS',
    title: 'Template auto-escaping bypassed',
    explanation: 'Marks a string as safe HTML (mark_safe or |safe), disabling template escaping and risking script injection if external data is included.',
    extensions: [...PY_EXTS, ...HTML_EXTS],
    pattern: /\bmark_safe\s*\(|\bautoescape\s*=\s*False\b/,
  },
  {
    id: 'code-xss-go',
    severity: 'medium',
    category: 'XSS',
    title: 'Unescaped template.HTML conversion',
    explanation: 'Wraps a string in Go template.HTML/JS/CSS, bypassing html/template contextual escaping.',
    extensions: GO_EXTS,
    pattern: /\btemplate\.(?:HTML|JS|CSS|HTMLAttr)\s*\(/,
  },
  {
    id: 'code-xss-ruby',
    severity: 'medium',
    category: 'XSS',
    title: 'Raw HTML marked safe in template',
    explanation: 'Calls html_safe or raw() to bypass Rails/ERB escaping, exposing the page to script injection if dynamic content is passed.',
    extensions: [...RUBY_EXTS, ...HTML_EXTS],
    pattern: /\.html_safe\b|\braw\s*\(/,
  },
  {
    id: 'code-xss-php',
    severity: 'medium',
    category: 'XSS',
    title: 'Direct echo of superglobal request input',
    explanation: 'Outputs request parameters directly to the HTML response without escaping, allowing reflected cross-site scripting.',
    extensions: PHP_EXTS,
    pattern: /\b(?:echo|print)\s+.*\$_(?:GET|POST|REQUEST|COOKIE)\b/,
  },

  // --- Dynamic Code Execution / Unsafe Eval ---
  {
    id: 'code-eval-js',
    severity: 'high',
    category: 'Code Execution',
    title: 'Dynamic JavaScript code evaluation',
    explanation: 'Executes strings as JavaScript code via eval or new Function, enabling arbitrary code execution when untrusted data is evaluated.',
    extensions: JS_TS_EXTS,
    pattern: /\b(?:eval|Function)\s*\(\s*(?!['"`]\s*['"`])/,
    excludePattern: /\.(?:eval|Function)\s*\(/,
  },
  {
    id: 'code-eval-py',
    severity: 'high',
    category: 'Code Execution',
    title: 'Dynamic Python code evaluation',
    explanation: 'Calls eval() or exec() on runtime strings, allowing arbitrary code execution if external input reaches the expression.',
    extensions: PY_EXTS,
    pattern: /(?<!\.)\b(?:eval|exec)\s*\(/,
  },
  {
    id: 'code-eval-php',
    severity: 'critical',
    category: 'Code Execution',
    title: 'Dynamic PHP eval() execution',
    explanation: 'Evaluates runtime strings as PHP code, creating a critical arbitrary code execution risk when input is not strictly constant.',
    extensions: PHP_EXTS,
    pattern: /\beval\s*\(/,
  },
  {
    id: 'code-eval-ruby',
    severity: 'high',
    category: 'Code Execution',
    title: 'Dynamic Ruby code evaluation',
    explanation: 'Executes runtime strings as Ruby code via eval/instance_eval/class_eval, risking arbitrary code execution.',
    extensions: RUBY_EXTS,
    pattern: /\b(?:eval|instance_eval|class_eval|module_eval)\s*\(/,
  },

  // --- Insecure Deserialization ---
  {
    id: 'code-deser-py-pickle',
    severity: 'high',
    category: 'Insecure Deserialization',
    title: 'Unsafe pickle deserialization',
    explanation: 'Deserializing data with pickle can execute arbitrary Python code during loading if the payload originates from an untrusted source.',
    extensions: PY_EXTS,
    pattern: /\b(?:pickle|cPickle|_pickle)\.(?:loads?|Unpickler)\s*\(/,
  },
  {
    id: 'code-deser-py-yaml',
    severity: 'high',
    category: 'Insecure Deserialization',
    title: 'Unsafe YAML loader usage',
    explanation: 'Uses yaml.load without a safe loader or with an unsafe Loader class, allowing crafted YAML tags to instantiate arbitrary objects or execute code.',
    extensions: PY_EXTS,
    pattern: /\byaml\.load\s*\((?![^)]*SafeLoader)[^)]*\)|\byaml\.unsafe_load\s*\(/,
  },
  {
    id: 'code-deser-php',
    severity: 'high',
    category: 'Insecure Deserialization',
    title: 'Unsafe PHP unserialize() call',
    explanation: 'Deserializes PHP objects without restricting allowed classes, which can trigger object injection and arbitrary code execution.',
    extensions: PHP_EXTS,
    pattern: /\bunserialize\s*\(/,
  },
  {
    id: 'code-deser-ruby',
    severity: 'high',
    category: 'Insecure Deserialization',
    title: 'Unsafe Ruby Marshal or YAML load',
    explanation: 'Loads serialized objects with Marshal.load or YAML.load, which can execute arbitrary code when processing untrusted data.',
    extensions: RUBY_EXTS,
    pattern: /\b(?:Marshal\.load|YAML\.load)\s*\(/,
  },
  {
    id: 'code-deser-java',
    severity: 'high',
    category: 'Insecure Deserialization',
    title: 'Java ObjectInputStream deserialization',
    explanation: 'Uses native Java ObjectInputStream deserialization, which can trigger gadget chains and remote code execution on untrusted byte streams.',
    extensions: JAVA_KT_EXTS,
    pattern: /\bnew\s+ObjectInputStream\s*\(|\bXMLDecoder\s*\(/,
  },
  {
    id: 'code-deser-cs',
    severity: 'high',
    category: 'Insecure Deserialization',
    title: 'Unsafe .NET BinaryFormatter usage',
    explanation: 'BinaryFormatter and NetDataContractSerializer allow arbitrary object instantiation and code execution when deserializing untrusted input.',
    extensions: CS_EXTS,
    pattern: /\b(?:BinaryFormatter|SoapFormatter|NetDataContractSerializer|LosFormatter)\b/,
  },

  // --- Weak Cryptography & Randomness ---
  {
    id: 'code-crypto-weak-hash',
    severity: 'medium',
    category: 'Weak Cryptography',
    title: 'Weak cryptographic hash algorithm (MD5/SHA-1)',
    explanation: 'Uses MD5 or SHA-1, which are cryptographically broken against collision attacks and unsuitable for passwords, signatures, or security digests.',
    extensions: [...JS_TS_EXTS, ...PY_EXTS, ...GO_EXTS, ...JAVA_KT_EXTS, ...PHP_EXTS, ...RUBY_EXTS, ...CS_EXTS, ...RUST_EXTS],
    pattern: /(?:createHash\s*\(\s*['"](?:md5|sha1)['"]|hashlib\.(?:md5|sha1)\s*\(|\b(?:md5|sha1)\.(?:New|Sum)\s*\(|MessageDigest\.getInstance\s*\(\s*["'](?:MD5|SHA-?1)["']|\b(?:MD5|SHA1)\.Create\s*\(|Digest::(?:MD5|SHA1))/i,
  },
  {
    id: 'code-crypto-weak-cipher',
    severity: 'medium',
    category: 'Weak Cryptography',
    title: 'Deprecated symmetric cipher or ECB mode',
    explanation: 'References DES, 3DES, RC4, or ECB cipher mode, which leak structural patterns or rely on weak key sizes.',
    extensions: [...JS_TS_EXTS, ...PY_EXTS, ...GO_EXTS, ...JAVA_KT_EXTS, ...PHP_EXTS, ...CS_EXTS],
    pattern: /(?:createCipher(?:iv)?\s*\(\s*['"](?:des|rc4|aes-\d+-ecb)|Cipher\.getInstance\s*\(\s*["'][^"']*(?:DES|RC4|ECB)|AES\.MODE_ECB)/i,
  },

  // --- TLS / Certificate Verification Disabled ---
  {
    id: 'code-tls-disabled',
    severity: 'high',
    category: 'TLS / Transport Security',
    title: 'TLS certificate verification disabled',
    explanation: 'Disables SSL/TLS certificate validation, allowing man-in-the-middle attackers to intercept or alter encrypted network traffic.',
    extensions: 'all',
    pattern: /(?:rejectUnauthorized\s*:\s*false|verify\s*=\s*False|InsecureSkipVerify\s*:\s*true|CURLOPT_SSL_VERIFYPEER\s*(?:=>|,)\s*(?:false|0)|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|VERIFY_NONE|ssl\._create_unverified_context|ServerCertificateCustomValidationCallback.*=>\s*true)/,
  },

  // --- Web Security Misconfigurations ---
  {
    id: 'code-cors-wildcard-creds',
    severity: 'high',
    category: 'Security Misconfiguration',
    title: 'Permissive CORS origin with credentials',
    explanation: 'Combines wildcard or reflected origins with credentials enabled, allowing untrusted websites to make authenticated cross-origin requests.',
    extensions: [...JS_TS_EXTS, ...PY_EXTS, ...GO_EXTS, ...JAVA_KT_EXTS, ...PHP_EXTS, ...RUBY_EXTS, ...CS_EXTS],
    pattern: /Access-Control-Allow-Origin['"]?\s*[:=,]\s*['"]?\*['"]?[\s\S]{0,120}Access-Control-Allow-Credentials['"]?\s*[:=,]\s*['"]?true/i,
  },
  {
    id: 'code-debug-enabled',
    severity: 'medium',
    category: 'Security Misconfiguration',
    title: 'Debug mode explicitly enabled',
    explanation: 'Leaves framework debug mode turned on, which can expose stack traces, internal state, or interactive debugging endpoints.',
    extensions: [...PY_EXTS, ...JS_TS_EXTS, ...PHP_EXTS, ...RUBY_EXTS],
    pattern: /(?:\bDEBUG\s*=\s*True\b|\.run\s*\([^)]*debug\s*=\s*True|APP_DEBUG\s*=\s*true)/,
  },
  {
    id: 'code-cookie-insecure',
    severity: 'low',
    category: 'Cookie Security',
    title: 'Cookie security flag explicitly disabled',
    explanation: 'Explicitly sets httpOnly: false or secure: false on a cookie, exposing session cookies to client-side scripts or unencrypted HTTP traffic.',
    extensions: [...JS_TS_EXTS, ...PY_EXTS, ...PHP_EXTS, ...JAVA_KT_EXTS, ...CS_EXTS],
    pattern: /\b(?:httpOnly|httponly)\s*[:=]\s*false|\bsecure\s*[:=]\s*false/,
  },

  // --- Memory & Native Safety (C/C++/Rust) ---
  {
    id: 'code-mem-c-unsafe',
    severity: 'high',
    category: 'Memory Safety',
    title: 'Unbounded C string copy or input function',
    explanation: 'Calls a legacy C function (gets, strcpy, strcat, sprintf) that does not enforce destination buffer bounds, risking buffer overflow corruption.',
    extensions: C_CPP_EXTS,
    pattern: /\b(?:gets|strcpy|strcat|sprintf|vsprintf)\s*\(/,
  },
  {
    id: 'code-mem-rust-unsafe',
    severity: 'low',
    category: 'Memory Safety',
    title: 'Rust unsafe block usage',
    explanation: 'Enters an unsafe block where the compiler disables memory-safety and aliasing guarantees; bugs inside can cause undefined behavior.',
    extensions: RUST_EXTS,
    pattern: /\bunsafe\s*(?:\{|fn\s)/,
  },

  // --- Infrastructure / Container / IaC ---
  {
    id: 'code-infra-privileged',
    severity: 'high',
    category: 'Container Security',
    title: 'Privileged container mode enabled',
    explanation: 'Grants a container full host-level kernel capabilities, enabling container escape if a process inside is compromised.',
    extensions: INFRA_EXTS,
    pattern: /\bprivileged\s*:\s*true\b/,
  },
  {
    id: 'code-infra-open-cidr',
    severity: 'medium',
    category: 'Cloud Configuration',
    title: 'Unrestricted network ingress CIDR (0.0.0.0/0)',
    explanation: 'Opens a security group or firewall ingress rule to all IPv4 addresses on the internet.',
    extensions: ['.tf', '.hcl', '.yml', '.yaml'],
    pattern: /["']0\.0\.0\.0\/0["']/,
    excludePattern: /egress|outbound/i,
  },
  {
    id: 'code-docker-root',
    severity: 'low',
    category: 'Container Security',
    title: 'Container configured to run as root',
    explanation: 'Explicitly runs the container process as the root user, expanding the blast radius if the application is compromised.',
    extensions: ['dockerfile'],
    pattern: /^\s*USER\s+(?:root|0)\s*$/i,
  },

  // --- Path Traversal ---
  {
    id: 'code-path-traversal',
    severity: 'medium',
    category: 'Path Traversal',
    title: 'File access using request parameter directly',
    explanation: 'Passes HTTP request input directly into a file read/send call without validating the resolved directory, risking arbitrary file disclosure.',
    extensions: [...JS_TS_EXTS, ...PY_EXTS, ...PHP_EXTS, ...RUBY_EXTS, ...GO_EXTS],
    pattern: /(?:readFile(?:Sync)?|sendFile|createReadStream|file_get_contents|open)\s*\([^)]*(?:req\.(?:query|params|body)|request\.(?:args|form|GET|POST)|\$_(?:GET|POST|REQUEST)|params\[)/,
  },

  // --- Mobile (Swift / Dart / Flutter) ---
  {
    id: 'code-mobile-dart-tls',
    severity: 'high',
    category: 'TLS / Transport Security',
    title: 'Dart/Flutter badCertificateCallback bypassed',
    explanation: 'Accepts all invalid TLS certificates in an HTTP client callback, exposing mobile network traffic to interception.',
    extensions: SWIFT_DART_EXTS,
    pattern: /badCertificateCallback\s*=\s*\([^)]*\)\s*=>\s*true/,
  },
];

const SECRET_RULES: SecretRule[] = [
  {
    id: 'secret-aws-access-key',
    severity: 'critical',
    category: 'Cloud Credential',
    title: 'AWS Access Key ID detected',
    explanation: 'A hardcoded AWS access key identifier appears in source code or configuration, which can expose cloud account access if paired with a secret key.',
    pattern: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/,
  },
  {
    id: 'secret-private-key',
    severity: 'critical',
    category: 'Private Key',
    title: 'Embedded private cryptographic key',
    explanation: 'A PEM-encoded private key block is stored directly in the repository, allowing anyone with read access to impersonate the service or decrypt data.',
    pattern: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/,
  },
  {
    id: 'secret-github-token',
    severity: 'critical',
    category: 'API Token',
    title: 'GitHub personal access token detected',
    explanation: 'A GitHub authentication token is hardcoded in the file, granting unauthorized access to repositories or APIs within the token scope.',
    pattern: /\b(gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/,
  },
  {
    id: 'secret-gitlab-token',
    severity: 'critical',
    category: 'API Token',
    title: 'GitLab access token detected',
    explanation: 'A hardcoded GitLab personal or project token is present in the codebase, exposing repository and pipeline access.',
    pattern: /\b(glpat-[A-Za-z0-9\-_]{20,})\b/,
  },
  {
    id: 'secret-google-api-key',
    severity: 'high',
    category: 'API Key',
    title: 'Google API key detected',
    explanation: 'A Google API key literal is embedded in the repository, which may allow unauthorized quota use or API access depending on its restrictions.',
    pattern: /\b(AIza[0-9A-Za-z\-_]{35})\b/,
  },
  {
    id: 'secret-openai-anthropic',
    severity: 'critical',
    category: 'API Key',
    title: 'AI provider API key detected',
    explanation: 'A live OpenAI or Anthropic secret API key is committed in source code, allowing unauthorized billing and API calls.',
    pattern: /\b(sk-(?:proj|ant|live)-[A-Za-z0-9\-_]{24,})\b/,
  },
  {
    id: 'secret-stripe-key',
    severity: 'critical',
    category: 'Payment Credential',
    title: 'Stripe live secret or webhook key detected',
    explanation: 'A hardcoded Stripe live API or webhook signing key appears in the repository, risking unauthorized financial operations.',
    pattern: /\b((?:sk|rk)_live_[0-9A-Za-z]{24,}|whsec_[0-9A-Za-z]{24,})\b/,
  },
  {
    id: 'secret-slack',
    severity: 'high',
    category: 'Messaging Token',
    title: 'Slack token or webhook URL detected',
    explanation: 'A Slack API token or incoming webhook URL is committed in the repository, permitting unauthorized workspace reads or message posting.',
    pattern: /\b(xox[baprs]-[0-9A-Za-z\-]{18,}|https:\/\/hooks\.slack\.com\/services\/T[A-Z0-9]+\/B[A-Z0-9]+\/[A-Za-z0-9]+)/,
  },
  {
    id: 'secret-sendgrid',
    severity: 'high',
    category: 'API Key',
    title: 'SendGrid API key detected',
    explanation: 'A hardcoded SendGrid secret key is exposed in the file, enabling unauthorized email sending from the account.',
    pattern: /\b(SG\.[A-Za-z0-9\-_]{22}\.[A-Za-z0-9\-_]{43})\b/,
  },
  {
    id: 'secret-npm-pypi',
    severity: 'critical',
    category: 'Registry Token',
    title: 'Package registry publish token detected',
    explanation: 'An npm or PyPI authentication token is present in the codebase, risking unauthorized package publication or supply-chain tampering.',
    pattern: /\b(npm_[A-Za-z0-9]{36}|pypi-AgEIcHlwaS5vcmc[A-Za-z0-9\-_]{40,})\b/,
  },
  {
    id: 'secret-db-url',
    severity: 'high',
    category: 'Database Credential',
    title: 'Database connection URL with embedded password',
    explanation: 'A database URI includes a plaintext username and password directly in the file, exposing direct database access.',
    pattern: /\b((?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp):\/\/[^:\s'"`/@]+:([^@\s'"`/]{4,})@[^/\s'"`]+)/i,
    secretGroup: 2,
  },
  {
    id: 'secret-jwt',
    severity: 'medium',
    category: 'Token',
    title: 'Hardcoded JSON Web Token (JWT)',
    explanation: 'A complete JWT literal is stored in code or config; if active, it may carry valid session claims or sensitive payload metadata.',
    pattern: /\b(eyJ[A-Za-z0-9\-_]{15,}\.eyJ[A-Za-z0-9\-_]{15,}\.[A-Za-z0-9\-_]{15,})\b/,
  },
  {
    id: 'secret-generic-assignment',
    severity: 'medium',
    category: 'Hardcoded Secret',
    title: 'Potential hardcoded credential assignment',
    explanation: 'Assigns a literal high-entropy value to a variable or config key named like a secret, password, or API key.',
    pattern: /\b(?:api_?key|secret_?key|client_?secret|access_?token|auth_?token|private_?key|db_?password|password)\b\s*[:=]\s*['"]([A-Za-z0-9+/=_\-!@#$%^&*]{16,})['"]/i,
    secretGroup: 1,
  },
];

function getFileExt(filePath: string): string {
  const base = filePath.split('/').pop()?.toLowerCase() ?? '';
  if (base === 'dockerfile' || base.startsWith('dockerfile.')) return 'dockerfile';
  const dot = base.lastIndexOf('.');
  return dot >= 0 ? base.slice(dot) : '';
}

function isSkippableMinified(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith('.min.js') ||
    lower.endsWith('.min.css') ||
    lower.endsWith('.bundle.js') ||
    lower.endsWith('.map') ||
    lower.includes('node_modules/')
  );
}

function isLikelyCommentLine(line: string, ext: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return true;
  if (ext === '.py' || ext === '.rb' || ext === '.sh' || ext === '.bash' || ext === '.yml' || ext === '.yaml' || ext === '.toml' || ext === 'dockerfile') {
    return trimmed.startsWith('#');
  }
  if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return true;
  if (ext === '.html' || ext === '.xml' || ext === '.svg') return trimmed.startsWith('<!--');
  return false;
}

function isPlaceholderSecret(val: string): boolean {
  const lower = val.toLowerCase();
  return (
    lower.includes('example') ||
    lower.includes('placeholder') ||
    lower.includes('your_') ||
    lower.includes('your-') ||
    lower.includes('my_') ||
    lower.includes('changeme') ||
    lower.includes('replace') ||
    lower.includes('dummy') ||
    lower.includes('sample') ||
    lower.includes('test_') ||
    lower.includes('fake') ||
    lower.includes('xxxx') ||
    lower.includes('000000') ||
    lower.includes('${') ||
    lower.includes('<') ||
    lower === 'password' ||
    lower === 'secret' ||
    lower === 'localhost' ||
    /^(.)\1{5,}$/.test(val)
  );
}

function calculateEntropy(str: string): number {
  const freq = new Map<string, number>();
  for (const ch of str) freq.set(ch, (freq.get(ch) ?? 0) + 1);
  let entropy = 0;
  for (const count of freq.values()) {
    const p = count / str.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function redactSecret(raw: string): string {
  if (raw.includes('PRIVATE KEY')) return '[REDACTED PRIVATE KEY]';
  if (raw.length <= 8) return '****';
  return `${raw.slice(0, 4)}****${raw.slice(-3)}`;
}

function redactLineWithMatch(line: string, secretValue: string): string {
  const redacted = secretValue
    ? line.replaceAll(secretValue, redactSecret(secretValue))
    : line;
  return redacted.trim().slice(0, 140);
}

function isTestOrDocPath(filePath: string): boolean {
  const lower = filePath.toLowerCase();
  return (
    lower.endsWith('.md') ||
    lower.endsWith('.txt') ||
    lower.endsWith('.rst') ||
    lower.endsWith('.example') ||
    lower.includes('.env.example') ||
    lower.includes('.env.sample') ||
    lower.includes('.env.template')
  );
}

function scanCodeAndSecrets(
  files: Record<string, string>
): { findings: SecurityFinding[]; filesScanned: number } {
  const findings: SecurityFinding[] = [];
  let filesScanned = 0;
  let seq = 0;

  for (const [filePath, content] of Object.entries(files)) {
    if (!content || isSkippableMinified(filePath)) continue;
    filesScanned++;
    const ext = getFileExt(filePath);
    const lines = content.split('\n');
    const ruleHits = new Map<string, number>();
    const isDocOrExample = isTestOrDocPath(filePath);
    const isLockfile =
      filePath.endsWith('package-lock.json') ||
      filePath.endsWith('yarn.lock') ||
      filePath.endsWith('pnpm-lock.yaml') ||
      filePath.endsWith('Cargo.lock') ||
      filePath.endsWith('go.sum') ||
      filePath.endsWith('poetry.lock') ||
      filePath.endsWith('composer.lock') ||
      filePath.endsWith('Gemfile.lock');

    const applicableCodeRules = isDocOrExample || isLockfile
      ? []
      : CODE_RULES.filter((r) => r.extensions === 'all' || r.extensions.includes(ext));

    for (let i = 0; i < lines.length; i++) {
      if (findings.length >= MAX_TOTAL_FINDINGS) break;
      const line = lines[i];
      if (!line || line.length > MAX_LINE_SCAN_LENGTH) continue;
      if (isLikelyCommentLine(line, ext)) continue;

      // 1. Secret leak rules (skip lockfiles & example templates)
      if (!isLockfile && !filePath.toLowerCase().includes('.env.example') && !filePath.toLowerCase().includes('.env.sample')) {
        for (const rule of SECRET_RULES) {
          const hits = ruleHits.get(rule.id) ?? 0;
          if (hits >= 2) continue;
          const m = rule.pattern.exec(line);
          if (!m) continue;

          const rawSecret = rule.secretGroup ? (m[rule.secretGroup] ?? '') : (m[1] ?? m[0]);
          if (rule.id === 'secret-generic-assignment') {
            if (isPlaceholderSecret(rawSecret) || calculateEntropy(rawSecret) < 3.1) continue;
            if (/^https?:\/\//i.test(rawSecret)) continue;
          } else if (rule.id === 'secret-db-url') {
            if (isPlaceholderSecret(rawSecret)) continue;
          } else if (isPlaceholderSecret(m[0])) {
            continue;
          }

          ruleHits.set(rule.id, hits + 1);
          findings.push({
            id: `sec-${++seq}`,
            engine: 'secret',
            severity: rule.severity,
            title: rule.title,
            explanation: rule.explanation,
            file: filePath,
            line: i + 1,
            snippet: redactLineWithMatch(line, rawSecret),
            category: rule.category,
          });
        }
      }

      // 2. Multi-language code security rules
      for (const rule of applicableCodeRules) {
        const hits = ruleHits.get(rule.id) ?? 0;
        if (hits >= MAX_CODE_FINDINGS_PER_RULE_PER_FILE) continue;
        if (!rule.pattern.test(line)) continue;
        if (rule.excludePattern && rule.excludePattern.test(line)) continue;

        ruleHits.set(rule.id, hits + 1);
        findings.push({
          id: `code-${++seq}`,
          engine: 'code',
          severity: rule.severity,
          title: rule.title,
          explanation: rule.explanation,
          file: filePath,
          line: i + 1,
          snippet: line.trim().slice(0, 140),
          category: rule.category,
        });
      }
    }
  }

  return { findings, filesScanned };
}

// --- Multi-ecosystem dependency extraction for OSV ---

function cleanExactVersion(raw: string): string | null {
  const s = raw.trim().replace(/^['"]|['"]$/g, '');
  if (!s || s === '*' || s === 'latest' || s.startsWith('file:') || s.startsWith('workspace:') || s.startsWith('git+') || s.startsWith('http')) {
    return null;
  }
  const stripped = s.replace(/^[~^=v]+/, '').trim();
  if (/^\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.-]+)?$/.test(stripped)) {
    return stripped;
  }
  return null;
}

function parseManifestsForDeps(manifests: Record<string, string>): {
  deps: ParsedDependency[];
  ecosystems: string[];
  manifestsScanned: number;
} {
  const deps: ParsedDependency[] = [];
  const seen = new Set<string>();
  const ecosystems = new Set<string>();
  let manifestsScanned = 0;

  const pushDep = (dep: ParsedDependency) => {
    const key = `${dep.ecosystem}:${dep.name}@${dep.version}`;
    if (seen.has(key)) return;
    seen.add(key);
    ecosystems.add(dep.ecosystem);
    deps.push(dep);
  };

  for (const [filePath, content] of Object.entries(manifests)) {
    if (!content) continue;
    const base = (filePath.split('/').pop() ?? '').toLowerCase();

    // 1. npm: package-lock.json
    if (base === 'package-lock.json') {
      manifestsScanned++;
      try {
        const json = JSON.parse(content) as {
          packages?: Record<string, { version?: string }>;
          dependencies?: Record<string, { version?: string }>;
        };
        if (json.packages && typeof json.packages === 'object') {
          for (const [pkgPath, meta] of Object.entries(json.packages)) {
            if (!pkgPath.includes('node_modules/') || !meta?.version) continue;
            const name = pkgPath.slice(pkgPath.lastIndexOf('node_modules/') + 'node_modules/'.length);
            const ver = cleanExactVersion(meta.version);
            if (name && ver) pushDep({ name, version: ver, ecosystem: 'npm', file: filePath });
          }
        } else if (json.dependencies && typeof json.dependencies === 'object') {
          for (const [name, meta] of Object.entries(json.dependencies)) {
            const ver = meta?.version ? cleanExactVersion(meta.version) : null;
            if (name && ver) pushDep({ name, version: ver, ecosystem: 'npm', file: filePath });
          }
        }
      } catch {
        // Ignore malformed JSON
      }
      continue;
    }

    // 2. npm: package.json
    if (base === 'package.json') {
      manifestsScanned++;
      try {
        const json = JSON.parse(content) as {
          dependencies?: Record<string, string>;
          devDependencies?: Record<string, string>;
        };
        for (const group of [json.dependencies, json.devDependencies]) {
          if (!group || typeof group !== 'object') continue;
          for (const [name, rawVer] of Object.entries(group)) {
            if (typeof rawVer !== 'string') continue;
            const ver = cleanExactVersion(rawVer);
            if (ver) pushDep({ name, version: ver, ecosystem: 'npm', file: filePath });
          }
        }
      } catch {
        // Ignore malformed JSON
      }
      continue;
    }

    // 3. npm: yarn.lock
    if (base === 'yarn.lock') {
      manifestsScanned++;
      let currentName = '';
      for (const line of content.split('\n')) {
        const hdr = /^"?(@?[^@\s"]+)@[^:]+:/i.exec(line);
        if (hdr) {
          currentName = hdr[1];
          continue;
        }
        const verMatch = /^\s+version\s+"?([^"\s]+)"?/.exec(line);
        if (verMatch && currentName) {
          const ver = cleanExactVersion(verMatch[1]);
          if (ver) pushDep({ name: currentName, version: ver, ecosystem: 'npm', file: filePath });
          currentName = '';
        }
      }
      continue;
    }

    // 4. npm: pnpm-lock.yaml
    if (base === 'pnpm-lock.yaml') {
      manifestsScanned++;
      for (const line of content.split('\n')) {
        const m = /^\s+'?\/?(@?[a-z0-9._-]+(?:\/[a-z0-9._-]+)?)@([0-9]+\.[0-9]+\.[0-9]+[^(\s':]*)/i.exec(line);
        if (m) {
          const ver = cleanExactVersion(m[2]);
          if (ver) pushDep({ name: m[1], version: ver, ecosystem: 'npm', file: filePath });
        }
      }
      continue;
    }

    // 5. PyPI: requirements*.txt
    if (base.startsWith('requirements') && base.endsWith('.txt')) {
      manifestsScanned++;
      const lines = content.split('\n');
      for (let i = 0; i < lines.length; i++) {
        const clean = lines[i].split('#')[0].trim();
        const m = /^([A-Za-z0-9._-]+)(?:\[[^\]]+\])?\s*(?:==|~=)\s*([0-9][A-Za-z0-9._+-]*)/.exec(clean);
        if (m) {
          pushDep({ name: m[1], version: m[2], ecosystem: 'PyPI', file: filePath, line: i + 1 });
        }
      }
      continue;
    }

    // 6. PyPI: poetry.lock
    if (base === 'poetry.lock') {
      manifestsScanned++;
      let pkgName = '';
      for (const line of content.split('\n')) {
        if (line.trim() === '[[package]]') {
          pkgName = '';
          continue;
        }
        const n = /^name\s*=\s*"([^"]+)"/.exec(line.trim());
        if (n) pkgName = n[1];
        const v = /^version\s*=\s*"([^"]+)"/.exec(line.trim());
        if (v && pkgName) {
          pushDep({ name: pkgName, version: v[1], ecosystem: 'PyPI', file: filePath });
          pkgName = '';
        }
      }
      continue;
    }

    // 7. PyPI: Pipfile.lock
    if (base === 'pipfile.lock') {
      manifestsScanned++;
      try {
        const json = JSON.parse(content) as Record<string, Record<string, { version?: string }>>;
        for (const section of ['default', 'develop']) {
          const depsObj = json[section];
          if (!depsObj || typeof depsObj !== 'object') continue;
          for (const [name, meta] of Object.entries(depsObj)) {
            const ver = meta?.version ? cleanExactVersion(meta.version) : null;
            if (ver) pushDep({ name, version: ver, ecosystem: 'PyPI', file: filePath });
          }
        }
      } catch {
        // Ignore malformed JSON
      }
      continue;
    }

    // 8. PyPI: pyproject.toml
    if (base === 'pyproject.toml') {
      manifestsScanned++;
      for (const m of content.matchAll(/["']([A-Za-z0-9._-]+)(?:\[[^\]]+\])?\s*==\s*([0-9][A-Za-z0-9._+-]*)["']/g)) {
        pushDep({ name: m[1], version: m[2], ecosystem: 'PyPI', file: filePath });
      }
      continue;
    }

    // 9. Go: go.mod
    if (base === 'go.mod') {
      manifestsScanned++;
      const lines = content.split('\n');
      let inRequire = false;
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].split('//')[0].trim();
        if (t.startsWith('require (')) { inRequire = true; continue; }
        if (inRequire && t === ')') { inRequire = false; continue; }
        const single = t.startsWith('require ') ? t.slice(8).trim() : (inRequire ? t : '');
        const m = /^([a-zA-Z0-9._/-]+)\s+v([0-9][A-Za-z0-9._+-]*)/.exec(single);
        if (m) {
          pushDep({ name: m[1], version: m[2], ecosystem: 'Go', file: filePath, line: i + 1 });
        }
      }
      continue;
    }

    // 10. Rust: Cargo.lock / Cargo.toml
    if (base === 'cargo.lock') {
      manifestsScanned++;
      let pkgName = '';
      for (const line of content.split('\n')) {
        if (line.trim() === '[[package]]') { pkgName = ''; continue; }
        const n = /^name\s*=\s*"([^"]+)"/.exec(line.trim());
        if (n) pkgName = n[1];
        const v = /^version\s*=\s*"([^"]+)"/.exec(line.trim());
        if (v && pkgName) {
          pushDep({ name: pkgName, version: v[1], ecosystem: 'crates.io', file: filePath });
          pkgName = '';
        }
      }
      continue;
    }
    if (base === 'cargo.toml') {
      manifestsScanned++;
      for (const line of content.split('\n')) {
        const m = /^([A-Za-z0-9_-]+)\s*=\s*(?:"([~^=]?[0-9]+\.[0-9]+(?:\.[0-9]+)?)"|\{[^}]*version\s*=\s*"([~^=]?[0-9]+\.[0-9]+(?:\.[0-9]+)?))/.exec(line.trim());
        if (m) {
          const ver = cleanExactVersion(m[2] ?? m[3] ?? '');
          if (ver) pushDep({ name: m[1], version: ver, ecosystem: 'crates.io', file: filePath });
        }
      }
      continue;
    }

    // 11. PHP: composer.lock / composer.json
    if (base === 'composer.lock') {
      manifestsScanned++;
      try {
        const json = JSON.parse(content) as { packages?: Array<{ name?: string; version?: string }>; 'packages-dev'?: Array<{ name?: string; version?: string }> };
        for (const p of [...(json.packages ?? []), ...(json['packages-dev'] ?? [])]) {
          const ver = p.version ? cleanExactVersion(p.version) : null;
          if (p.name && ver) pushDep({ name: p.name, version: ver, ecosystem: 'Packagist', file: filePath });
        }
      } catch {
        // Ignore
      }
      continue;
    }
    if (base === 'composer.json') {
      manifestsScanned++;
      try {
        const json = JSON.parse(content) as { require?: Record<string, string>; 'require-dev'?: Record<string, string> };
        for (const group of [json.require, json['require-dev']]) {
          if (!group) continue;
          for (const [name, rawVer] of Object.entries(group)) {
            if (!name.includes('/')) continue;
            const ver = cleanExactVersion(rawVer);
            if (ver) pushDep({ name, version: ver, ecosystem: 'Packagist', file: filePath });
          }
        }
      } catch {
        // Ignore
      }
      continue;
    }

    // 12. Ruby: Gemfile.lock
    if (base === 'gemfile.lock') {
      manifestsScanned++;
      for (const line of content.split('\n')) {
        const m = /^ {4}([A-Za-z0-9._-]+)\s+\(([0-9][A-Za-z0-9._-]*)\)/.exec(line);
        if (m) pushDep({ name: m[1], version: m[2], ecosystem: 'RubyGems', file: filePath });
      }
      continue;
    }

    // 13. Java/Kotlin: pom.xml / build.gradle
    if (base === 'pom.xml') {
      manifestsScanned++;
      for (const m of content.matchAll(/<dependency>([\s\S]{0,600}?)<\/dependency>/g)) {
        const g = /<groupId>([^<]+)<\/groupId>/.exec(m[1])?.[1]?.trim();
        const a = /<artifactId>([^<]+)<\/artifactId>/.exec(m[1])?.[1]?.trim();
        const v = /<version>([^<]+)<\/version>/.exec(m[1])?.[1]?.trim();
        if (g && a && v && !v.includes('${')) {
          const ver = cleanExactVersion(v);
          if (ver) pushDep({ name: `${g}:${a}`, version: ver, ecosystem: 'Maven', file: filePath });
        }
      }
      continue;
    }
    if (base === 'build.gradle' || base === 'build.gradle.kts') {
      manifestsScanned++;
      for (const m of content.matchAll(/['"]([a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+):([0-9]+\.[0-9]+(?:\.[0-9]+)?[^'"]*)['"]/g)) {
        const ver = cleanExactVersion(m[2]);
        if (ver) pushDep({ name: m[1], version: ver, ecosystem: 'Maven', file: filePath });
      }
      continue;
    }

    // 14. .NET / NuGet: *.csproj / packages.lock.json
    if (base.endsWith('.csproj')) {
      manifestsScanned++;
      for (const m of content.matchAll(/<PackageReference\s+Include="([^"]+)"\s+Version="([^"]+)"/gi)) {
        const ver = cleanExactVersion(m[2]);
        if (ver) pushDep({ name: m[1], version: ver, ecosystem: 'NuGet', file: filePath });
      }
      continue;
    }
    if (base === 'packages.lock.json') {
      manifestsScanned++;
      try {
        const json = JSON.parse(content) as { dependencies?: Record<string, Record<string, { resolved?: string }>> };
        for (const fw of Object.values(json.dependencies ?? {})) {
          for (const [name, meta] of Object.entries(fw ?? {})) {
            const ver = meta?.resolved ? cleanExactVersion(meta.resolved) : null;
            if (ver) pushDep({ name, version: ver, ecosystem: 'NuGet', file: filePath });
          }
        }
      } catch {
        // Ignore
      }
      continue;
    }

    // 15. Dart / Flutter: pubspec.lock
    if (base === 'pubspec.lock') {
      manifestsScanned++;
      let pkg = '';
      for (const line of content.split('\n')) {
        const p = /^ {2}([a-zA-Z0-9_]+):\s*$/.exec(line);
        if (p) pkg = p[1];
        const v = /^ {4}version:\s*"([^"]+)"/.exec(line);
        if (v && pkg) {
          pushDep({ name: pkg, version: v[1], ecosystem: 'Pub', file: filePath });
          pkg = '';
        }
      }
      continue;
    }

    // 16. Elixir: mix.lock
    if (base === 'mix.lock') {
      manifestsScanned++;
      for (const line of content.split('\n')) {
        const m = /^\s*"([a-zA-Z0-9_]+)":\s*\{:hex,\s*:[a-zA-Z0-9_]+,\s*"([^"]+)"/.exec(line);
        if (m) pushDep({ name: m[1], version: m[2], ecosystem: 'Hex', file: filePath });
      }
    }
  }

  return {
    deps: deps.slice(0, MAX_OSV_QUERIES),
    ecosystems: Array.from(ecosystems),
    manifestsScanned,
  };
}

function mapCvssVectorOrLabelToSeverity(vuln: {
  database_specific?: { severity?: string };
  severity?: Array<{ type?: string; score?: string }>;
}): SecuritySeverity {
  const dbSev = (vuln.database_specific?.severity ?? '').toUpperCase();
  if (dbSev === 'CRITICAL') return 'critical';
  if (dbSev === 'HIGH') return 'high';
  if (dbSev === 'MODERATE' || dbSev === 'MEDIUM') return 'medium';
  if (dbSev === 'LOW') return 'low';

  const rawScore = vuln.severity?.[0]?.score ?? '';
  const numMatch = /^\d+(?:\.\d+)?$/.exec(rawScore.trim());
  if (numMatch) {
    const score = Number(numMatch[0]);
    if (score >= 9.0) return 'critical';
    if (score >= 7.0) return 'high';
    if (score >= 4.0) return 'medium';
    return 'low';
  }
  return 'medium';
}

function toConciseVulnerabilityText(summary?: string, details?: string): string {
  const source = (summary || details || 'Known security vulnerability affecting this dependency version.')
    .replace(/```[\s\S]*?```/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#>*_`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (source.length <= 230) return source;
  const sentences = source.match(/[^.!?]+[.!?]/g);
  if (sentences && sentences[0].length >= 25 && sentences[0].length <= 230) {
    return sentences[0].trim();
  }
  return `${source.slice(0, 227).trim()}...`;
}

interface OsvVulnDetail {
  id: string;
  summary?: string;
  details?: string;
  aliases?: string[];
  database_specific?: { severity?: string };
  severity?: Array<{ type?: string; score?: string }>;
}

async function queryOsvDependencies(deps: ParsedDependency[]): Promise<{
  findings: SecurityFinding[];
  status: 'ok' | 'partial' | 'unavailable' | 'none';
  message?: string;
}> {
  if (deps.length === 0) {
    return { findings: [], status: 'none' };
  }

  let vulnIdsByDepIdx: Array<Array<{ id: string }>> = [];
  try {
    const res = await fetch(OSV_QUERY_BATCH_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        queries: deps.map((d) => ({
          package: { name: d.name, ecosystem: d.ecosystem },
          version: d.version,
        })),
      }),
      signal: AbortSignal.timeout(12000),
    });

    if (!res.ok) {
      return {
        findings: [],
        status: 'unavailable',
        message: `OSV vulnerability database returned HTTP ${res.status}.`,
      };
    }

    const data = (await res.json()) as { results?: Array<{ vulns?: Array<{ id: string }> }> };
    vulnIdsByDepIdx = (data.results ?? []).map((r) => r.vulns ?? []);
  } catch {
    return {
      findings: [],
      status: 'unavailable',
      message: 'Could not reach the OSV vulnerability service. Code and secret scans still completed.',
    };
  }

  // Gather unique advisory IDs paired with their matching deps
  const advisoryDeps = new Map<string, ParsedDependency[]>();
  for (let i = 0; i < deps.length; i++) {
    const vulns = vulnIdsByDepIdx[i] ?? [];
    for (const v of vulns) {
      if (!v?.id) continue;
      if (!advisoryDeps.has(v.id)) advisoryDeps.set(v.id, []);
      advisoryDeps.get(v.id)!.push(deps[i]);
    }
  }

  if (advisoryDeps.size === 0) {
    return { findings: [], status: 'ok' };
  }

  const allIds = Array.from(advisoryDeps.keys());
  const targetIds = allIds.slice(0, MAX_OSV_DETAIL_FETCHES);
  const partial = allIds.length > targetIds.length;
  const detailsMap = new Map<string, OsvVulnDetail>();

  // Fetch advisory details in bounded parallel batches of 8
  const BATCH_SIZE = 8;
  for (let i = 0; i < targetIds.length; i += BATCH_SIZE) {
    const batch = targetIds.slice(i, i + BATCH_SIZE);
    const settled = await Promise.allSettled(
      batch.map(async (id) => {
        const res = await fetch(`${OSV_VULN_BASE_URL}${encodeURIComponent(id)}`, {
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return null;
        return (await res.json()) as OsvVulnDetail;
      })
    );
    for (const item of settled) {
      if (item.status === 'fulfilled' && item.value?.id) {
        detailsMap.set(item.value.id, item.value);
      }
    }
  }

  const findings: SecurityFinding[] = [];
  let seq = 0;

  for (const id of targetIds) {
    const matchedDeps = advisoryDeps.get(id) ?? [];
    const primaryDep = matchedDeps[0];
    if (!primaryDep) continue;

    const detail = detailsMap.get(id);
    const cveAlias = detail?.aliases?.find((a) => a.startsWith('CVE-'));
    const refId = cveAlias ?? id;
    const severity = detail ? mapCvssVectorOrLabelToSeverity(detail) : 'medium';
    const explanation = toConciseVulnerabilityText(detail?.summary, detail?.details);

    findings.push({
      id: `osv-${++seq}`,
      engine: 'dependency',
      severity,
      title: `${primaryDep.name}@${primaryDep.version}`,
      explanation,
      file: primaryDep.file,
      line: primaryDep.line,
      category: `${primaryDep.ecosystem} Dependency`,
      referenceId: refId,
      packageName: primaryDep.name,
      packageVersion: primaryDep.version,
      ecosystem: primaryDep.ecosystem,
    });
  }

  return {
    findings,
    status: partial ? 'partial' : 'ok',
    message: partial ? `Showing the first ${targetIds.length} of ${allIds.length} matched OSV advisories.` : undefined,
  };
}

export const SECURITY_LOCKFILE_NAMES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'package.json',
  'requirements.txt',
  'requirements-dev.txt',
  'poetry.lock',
  'pipfile.lock',
  'pyproject.toml',
  'go.mod',
  'cargo.lock',
  'cargo.toml',
  'composer.lock',
  'composer.json',
  'gemfile.lock',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'packages.lock.json',
  'pubspec.lock',
  'mix.lock',
]);

export async function runSecurityScan(params: {
  repoId: string;
  sourceFiles: Record<string, string>;
  manifests: Record<string, string>;
  allTextFiles?: Record<string, string>;
  extraManifests?: Record<string, string>;
}): Promise<SecurityScanReport> {
  const { repoId, sourceFiles, manifests, allTextFiles, extraManifests } = params;

  const combinedManifests: Record<string, string> = {
    ...manifests,
    ...(extraManifests ?? {}),
  };

  // Merge all readable files without duplication for code & secret analysis
  const scannableFiles: Record<string, string> = {
    ...(allTextFiles ?? {}),
    ...manifests,
    ...sourceFiles,
  };

  const [{ findings: staticFindings, filesScanned }, parsedDeps] = [
    scanCodeAndSecrets(scannableFiles),
    parseManifestsForDeps(combinedManifests),
  ];

  const osvResult = await queryOsvDependencies(parsedDeps.deps);

  const allFindings = [...staticFindings, ...osvResult.findings].sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    if (a.engine !== b.engine) {
      const engRank = { secret: 0, dependency: 1, code: 2 };
      return engRank[a.engine] - engRank[b.engine];
    }
    return a.file.localeCompare(b.file);
  });

  const counts = {
    total: allFindings.length,
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    code: 0,
    dependency: 0,
    secret: 0,
  };

  for (const f of allFindings) {
    counts[f.severity]++;
    counts[f.engine]++;
  }

  return {
    repoId,
    scannedAt: new Date().toISOString(),
    filesScanned,
    manifestsScanned: parsedDeps.manifestsScanned,
    dependenciesChecked: parsedDeps.deps.length,
    ecosystemsDetected: parsedDeps.ecosystems,
    osvStatus: osvResult.status,
    osvMessage: osvResult.message,
    counts,
    findings: allFindings,
  };
}
