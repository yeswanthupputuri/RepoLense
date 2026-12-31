# RepoLens

RepoLens is an AI-assisted code repository analysis application that helps developers understand an unfamiliar codebase. Enter a public GitHub repository URL or upload a ZIP archive to explore its project structure, architecture, dependencies, source files, and potential security issues.

## 1. Project Overview and Purpose

Understanding a new codebase can require manually exploring many files and tracing how components connect. RepoLens brings key repository information into one interactive workspace.

It combines static repository analysis with Gemini-powered explanations to provide a useful overview of how a project is organized and how its components relate to one another.

## 2. Core Features and Capabilities

- **GitHub repository analysis:** Analyze a public repository using its GitHub URL.
- **ZIP upload:** Upload a source-code ZIP archive and analyze it without publishing it to GitHub.
- **AI-powered overview:** Generate a summary of the project, its purpose, and its technology stack using Gemini.
- **Architecture view:** Explore the detected project components and their relationships.
- **Dependency graph:** Visualize relationships between source files and dependencies.
- **File explorer:** Browse the repository structure and view available source files.
- **Security scanning:** Check supported source files for risky code patterns and possible exposed secrets.
- **Dependency vulnerability checks:** Check supported dependency manifests and lockfiles against the OSV vulnerability service.
- **PDF export:** Export available analysis and security information.

## 3. Application Workflow and Architecture Diagram

### Workflow

1. The user enters a GitHub repository URL or uploads a ZIP archive.
2. The Express backend retrieves repository files from GitHub or extracts files from the uploaded archive.
3. The dependency parser analyzes supported files and builds a dependency graph.
4. The Gemini service generates an AI-assisted repository overview and architecture explanation.
5. The security scanner checks supported code and dependency files.
6. The backend returns the analysis results to the React frontend.
7. The user explores the overview, architecture, dependencies, files, and security findings.

### Architecture diagram

```mermaid
flowchart TD
    U[User] --> UI[React Frontend]
    UI --> API[Express API Server]

    API --> GH[GitHub Repository Service]
    API --> ZIP[ZIP Extraction Service]

    GH --> DATA[Repository Files and Metadata]
    ZIP --> DATA

    DATA --> DP[Dependency Parser]
    DATA --> AI[Gemini AI Service]
    DATA --> SS[Security Scanner]

    DP --> GRAPH[Dependency Graph]
    AI --> SUMMARY[Repository Overview and Architecture]
    SS --> REPORT[Security Report]
    OSV[OSV Vulnerability API] <--> SS

    GRAPH --> API
    SUMMARY --> API
    REPORT --> API

    API --> UI
    UI --> V[Overview / Architecture / Dependencies / Files / Security]
```

## 4. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, TypeScript |
| Styling | Tailwind CSS 4 |
| Build tool | Vite |
| Backend | Node.js, Express |
| AI integration | Google Gemini API |
| Repository access | GitHub API |
| ZIP processing | JSZip |
| Validation | Zod |
| Dependency vulnerability data | OSV API |
| PDF export | jsPDF |
| Icons | Lucide React |

## 5. Backend and Frontend Architecture

### Frontend

The frontend is built with React and TypeScript. It provides the user interface for submitting repositories and exploring analysis results.

Main components include:

- `LandingView` – repository URL input and ZIP upload.
- `OverviewView` – repository summary and key information.
- `ArchitectureDiagram` – architecture visualization.
- `DependencyGraph` – source-file dependency visualization.
- `FileExplorer` – repository file browsing.
- `SecurityView` – security scan results.
- `App.tsx` – application state and navigation between views.

### Backend

The backend uses Node.js and Express. It receives frontend requests, processes repository data, coordinates analysis services, and returns results.

- `server.ts` – API routes and server setup.
- `backend/services/github.ts` – GitHub repository retrieval.
- `backend/services/zipExtractor.ts` – ZIP archive extraction.
- `backend/services/gemini.ts` – Gemini API integration.
- `backend/analyzers/dependencyParser.ts` – dependency analysis.
- `backend/analyzers/securityScanner.ts` – security checks.
- `shared/types/repo.ts` – shared TypeScript data types.

## 6. Detailed Local Setup Instructions

### Prerequisites

- Node.js 24.x
- npm
- A Google Gemini API key
- GitHub access for public repositories

Check that Node.js and npm are installed:

```bash
node --version
npm --version
```

### Step 1: Clone the repository

```bash
git clone https://github.com/<your-username>/<your-repository>.git
cd <your-repository>
```

Replace the placeholders with your GitHub repository details.

### Step 2: Install dependencies

```bash
npm install
```

### Step 3: Configure environment variables

Create a `.env` file in the project root and add the required configuration:

```env
GEMINI_API_KEY=your_gemini_api_key
APP_URL=http://localhost:3000
GITHUB_TOKEN=
```

See the next section for details about each variable.

### Step 4: Start the application

```bash
npm run dev
```

Open the application in your browser:

```text
http://localhost:3000
```

### Step 5: Check the backend

Open the following URL or run the command:

```text
http://localhost:3000/api/health
```

Or:

```bash
curl http://localhost:3000/api/health
```

A successful response is:

```json
{
  "ok": true
}
```

### Step 6: Build the application

To check TypeScript and generate the production frontend build:

```bash
npm run lint
npm run build
```

To start the integrated production server after building:

```bash
npm run start
```

## 7. Environment Variable Configuration

Create a `.env` file in the root directory.

| Variable | Required | Description |
|---|---|---|
| `GEMINI_API_KEY` | Yes | API key used by the backend to generate AI-assisted repository analysis. |
| `APP_URL` | No | Application URL. Set it to the local URL during development. |
| `GITHUB_TOKEN` | No | Optional GitHub token to help avoid unauthenticated API rate limits. |
| `PORT` | No | Server port. Defaults to `3000`. |

Example:

```env
GEMINI_API_KEY=your_gemini_api_key
APP_URL=http://localhost:3000
GITHUB_TOKEN=
PORT=3000
```

**Keep API keys and tokens private.** Do not commit your `.env` file to GitHub.

## 8. API Documentation with Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | Checks whether the backend is running. |
| `POST` | `/api/analyze` | Analyzes a GitHub repository. |
| `POST` | `/api/analyze-zip` | Analyzes an uploaded ZIP archive. |
| `GET` | `/api/file` | Retrieves a repository file's content. |
| `POST` | `/api/security-scan` | Runs or retrieves a security scan for an analyzed repository. |

### Analyze a GitHub repository

`POST /api/analyze`

Example JSON body:

```json
{
  "url": "https://github.com/owner/repository"
}
```

An optional `forceRefresh` boolean can request a fresh analysis instead of using the cached result.

### Analyze a ZIP archive

`POST /api/analyze-zip`

Send the ZIP file as the raw request body. Supported content types include `application/zip`, `application/x-zip-compressed`, and `application/octet-stream`. The upload limit is 25 MB.

### Retrieve a file

`GET /api/file`

Query parameters:

- `owner` – GitHub repository owner.
- `repo` – repository name.
- `branch` – branch name.
- `path` – path to the file inside the repository.

### Run a security scan

`POST /api/security-scan`

Example JSON body:

```json
{
  "repoId": "owner/repository"
}
```

An optional `forceRescan` boolean requests a new scan instead of returning a cached report. The repository must have been analyzed in the current backend process.

## 9. Security Scanning Explanation and Limitations

RepoLens uses static, rule-based checks and external dependency vulnerability information to identify potential security concerns.

### What it checks

- **Risky code patterns:** Looks for selected patterns associated with issues such as command injection and unsafe HTML handling.
- **Exposed secrets:** Searches supported files for patterns resembling API keys, tokens, passwords, and other credentials.
- **Dependency vulnerabilities:** Checks supported dependency manifests and lockfiles against the OSV vulnerability database.
- **Finding details:** Displays information such as the finding category, severity, affected file, and source location when available.

### Limitations

- The scanner uses predefined rules; it does not execute the target application.
- Pattern-based checks can produce false positives and may miss vulnerabilities.
- Only supported files and dependency formats are analyzed.
- Dependency results depend on the version information available and the OSV service.
- A clean scan does not guarantee that a repository is secure.

Use the results as an initial review. Verify findings and perform additional testing and manual security review before relying on them.

## 10. Project Directory Structure

```text
RepoLens/
├── backend/
│   ├── analyzers/
│   │   ├── dependencyParser.ts
│   │   └── securityScanner.ts
│   └── services/
│       ├── gemini.ts
│       ├── github.ts
│       └── zipExtractor.ts
├── frontend/
│   ├── components/
│   │   ├── ArchitectureDiagram.tsx
│   │   ├── DependencyGraph.tsx
│   │   ├── FileExplorer.tsx
│   │   ├── InteractiveBlueprint.tsx
│   │   ├── LandingView.tsx
│   │   ├── LoadingView.tsx
│   │   ├── OverviewView.tsx
│   │   ├── SecurityView.tsx
│   │   └── TechIcon.tsx
│   ├── utils/
│   │   ├── format.ts
│   │   └── pdfExport.ts
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── shared/
│   └── types/
│       └── repo.ts
├── public/
├── server.ts
├── index.html
├── package.json
├── tsconfig.json
├── vite.config.ts
├── .env.example
└── README.md
```

## 11. Conclusion

RepoLens brings repository exploration, AI-assisted codebase understanding, dependency visualization, and initial security checks into one application. It helps developers understand project structure and identify areas that may need further investigation, making it a useful starting point when working with unfamiliar codebases.
