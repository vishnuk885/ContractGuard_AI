 
<div align="center">

# 🛡️ ContractGuardAI

### Intelligent Contract Analysis · Multi-Model AI · Risk Detection · Verification

<p>
  <img src="https://readme-typing-svg.demolab.com?font=Fira+Code&weight=600&size=22&pause=1000&color=36BCF7&center=true&vCenter=true&width=750&lines=Understand+Contracts+with+AI;Detect+Risks+Before+They+Become+Problems;Extract+Clauses+and+Obligations;Verify+Insights+Across+Multiple+AI+Models" alt="Animated typing introduction" />
</p>

<p>
  <img src="https://img.shields.io/badge/AI-Multi--Model-blueviolet?style=for-the-badge&logo=googlegemini&logoColor=white" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" />
  <img src="https://img.shields.io/badge/Node.js-Backend-339933?style=for-the-badge&logo=nodedotjs&logoColor=white" />
  <img src="https://img.shields.io/badge/TypeScript-Strict-3178C6?style=for-the-badge&logo=typescript&logoColor=white" />
  <img src="https://img.shields.io/badge/MongoDB-Database-47A248?style=for-the-badge&logo=mongodb&logoColor=white" />
</p>

<p>
  <a href="https://github.com/vishnuk885/ContractGuard_AI">
    <img src="https://img.shields.io/badge/GitHub-Repository-181717?style=flat-square&logo=github" />
  </a>
  <img src="https://img.shields.io/badge/Architecture-Modular-informational?style=flat-square" />
  <img src="https://img.shields.io/badge/AI-Gemini%20%7C%20Groq%20%7C%20OpenRouter%20%7C%20Ollama-orange?style=flat-square" />
</p>

**Transform complex legal documents into structured, understandable, and actionable insights.**

[Overview](#-overview) · [Features](#-key-features) · [Architecture](#-system-architecture) · [Workflow](#-contract-analysis-workflow) · [Installation](#-getting-started) · [Configuration](#-environment-configuration)

</div>

---

## 📌 Overview

**ContractGuardAI** is a multi-model AI-powered contract analysis platform designed to help users understand legal documents, identify potentially risky clauses, extract important obligations, and verify AI-generated insights.

Traditional contract review can involve manually reading lengthy documents, locating important clauses, identifying hidden risks, and understanding complicated legal terminology.

ContractGuardAI aims to simplify this process through an AI-driven analysis workflow and multiple model-provider integrations.

Instead of depending on a single AI provider, the platform integrates:

- Google Gemini
- Groq
- OpenRouter
- Ollama (local model support)

The backend provides an AI gateway and orchestration layer to coordinate AI-powered contract analysis.

### 🎯 Project Vision

> Make contract intelligence more accessible by combining document processing, multi-model AI orchestration, structured analysis, and verification.

## ❓ The Problem

Contracts frequently contain complex language, lengthy clauses, ambiguous obligations, and conditions that may be difficult to identify during a quick review.

| Challenge | ContractGuardAI approach |
|---|---|
| Lengthy documents | AI-assisted document analysis |
| Difficult legal terminology | Structured, understandable insights |
| Important clauses are hard to locate | Clause extraction |
| Potential contractual risks | Risk detection |
| Scattered responsibilities | Obligation identification |
| Dependence on one AI provider | Multi-provider AI integration |
| Unverified AI responses | Multi-model verification workflow |

*AI-generated results are intended to support document understanding, not replace professional legal advice.*

---

## ✨ Key Features

### 🧠 1. AI-Powered Contract Intelligence

Analyze contract content using integrated AI providers to generate structured insights.

### 🔍 2. Clause Extraction

Identify and organize important contractual clauses to make lengthy documents easier to understand.

### ⚠️ 3. Risk Detection

Help identify potentially concerning contractual language and highlight areas that deserve additional review.

### 📋 4. Obligation Identification

Extract important responsibilities and obligations mentioned in contract documents.

### 🔄 5. Multi-Model AI Integration

Integrate multiple AI providers through a common backend architecture.

| Provider | Integration |
|---|---|
| Google Gemini | Gemini API |
| Groq | Groq API |
| OpenRouter | OpenRouter API |
| Ollama | Local model endpoint |

### 🧩 6. AI Gateway and Orchestration

A backend orchestration layer coordinates model interactions, routing policies, retries, fallback behavior, and AI configuration.

### 🛡️ 7. Verification-Oriented Analysis

Support verification workflows designed to improve confidence in AI-generated contract insights.

### 📊 8. Structured Results

Organize analysis into meaningful information that is easier to review and interpret.

---

## 🏗️ System Architecture

ContractGuardAI follows a modular full-stack architecture.

```mermaid
flowchart TB
    U([User])

    subgraph FRONTEND["Frontend Layer"]
        UI["React 19 Application"]
        PAGES["Application Pages"]
        COMPONENTS["Reusable UI Components"]
        STATE["TanStack Query"]
    end

    subgraph BACKEND["Backend Layer"]
        API["Express API"]
        AUTH["Authentication and Middleware"]
        VALIDATION["Zod Validation"]
        SERVICE["Business Logic"]
        GATEWAY["AI Gateway"]
        ORCHESTRATOR["AI Orchestration"]
        VERIFY["Verification Workflow"]
        REPOSITORY["Repository / Data Layer"]
    end

    subgraph AI["AI Provider Layer"]
        GEMINI["Google Gemini"]
        GROQ["Groq"]
        OPENROUTER["OpenRouter"]
        OLLAMA["Ollama"]
    end

    subgraph DATA["Persistence Layer"]
        MONGO[("MongoDB")]
    end

    U --> UI
    UI --> PAGES
    PAGES --> COMPONENTS
    COMPONENTS --> STATE
    STATE --> API

    API --> AUTH
    AUTH --> VALIDATION
    VALIDATION --> SERVICE
    SERVICE --> GATEWAY
    GATEWAY --> ORCHESTRATOR

    ORCHESTRATOR --> GEMINI
    ORCHESTRATOR --> GROQ
    ORCHESTRATOR --> OPENROUTER
    ORCHESTRATOR --> OLLAMA

    ORCHESTRATOR --> VERIFY
    VERIFY --> SERVICE
    SERVICE --> REPOSITORY
    REPOSITORY --> MONGO
```

### Architecture Layers

| Layer | Responsibility |
|---|---|
| Frontend | User interface and application interactions |
| API | HTTP request handling |
| Middleware | Request processing and security controls |
| Validation | Input validation using Zod |
| Business logic | Application-level processing |
| AI Gateway | AI provider integration |
| Orchestration | Coordination of AI analysis |
| Verification | Verification-oriented AI workflows |
| Repository | Database access and persistence |
| MongoDB | Persistent data storage |

---

## 🔄 Contract Analysis Workflow

The following diagram illustrates the intended high-level document-analysis journey.

```mermaid
flowchart TD
    A([Start]) --> B["Upload Contract"]
    B --> C["Validate Document"]
    C --> D{"Valid Document?"}

    D -->|No| E["Return Validation Error"]
    E --> B

    D -->|Yes| F["Extract Document Text"]
    F --> G["Prepare Contract Content"]
    G --> H["Identify Important Clauses"]

    H --> I["AI Analysis Gateway"]
    I --> J["Select AI Provider"]
    
    J --> K["Generate Analysis"]
    K --> L["Verification Workflow"]

    L --> M["Organize Analysis Results"]
    M --> N["Identify Potential Risks"]
    N --> O["Extract Obligations"]
    O --> P["Prepare Structured Insights"]

    P --> Q([Review Results])
```

---

## 🤖 Multi-Model AI Orchestration

One of the central architectural ideas behind ContractGuardAI is integrating multiple AI providers instead of coupling the application to a single model service.

```mermaid
flowchart TD
    A["Contract Analysis Request"] --> B["AI Gateway"]

    B --> C{"Routing Policy"}

    C -->|Gemini| D["Google Gemini"]
    C -->|Groq| E["Groq"]
    C -->|OpenRouter| F["OpenRouter"]
    C -->|Local| G["Ollama"]

    D --> H["Provider Response"]
    E --> H
    F --> H
    G --> H

    H --> I["Response Processing"]
    I --> J["Verification / Validation"]
    J --> K["Structured Output"]

    B -.-> L["Retry and Fallback Configuration"]
    L -.-> C
```

### Why Multi-Model Architecture?

- Reduces dependence on a single AI provider.
- Allows different providers to be configured.
- Supports local model integration through Ollama.
- Provides flexibility for model selection and routing policies.
- Creates a foundation for provider fallback and verification workflows.

*Actual provider selection, retry, fallback, and verification behavior depends on the configured implementation and environment.*

---

## 🔐 Authentication and Request Security

The application includes backend security-related dependencies and configuration for authentication and request protection.

The following diagram illustrates a typical protected-request flow.

```mermaid
sequenceDiagram
    actor User
    participant UI as React Frontend
    participant API as Express Backend
    participant Auth as Authentication Middleware
    participant DB as MongoDB

    User->>UI: Submit login credentials
    UI->>API: Send authentication request
    API->>DB: Retrieve user information
    DB-->>API: Return user record
    API->>API: Verify credentials
    API-->>UI: Return authentication response

    User->>UI: Access protected feature
    UI->>API: Send protected request
    API->>Auth: Validate authentication
    Auth->>API: Continue or reject request
    API->>DB: Perform authorized operation
    DB-->>API: Return result
    API-->>UI: Send response
```

---

## 🛠️ Technology Stack

### Frontend

<p>
  <img src="https://skillicons.dev/icons?i=react,ts,vite,tailwind,html,css" alt="Frontend technologies" />
</p>

- React 19
- TypeScript
- Vite
- Tailwind CSS v4
- React Router
- TanStack Query
- Recharts
- Lucide React
- Motion

### Backend

<p>
  <img src="https://skillicons.dev/icons?i=nodejs,express,ts" alt="Backend technologies" />
</p>

- Node.js
- Express.js
- TypeScript
- Zod
- Mongoose
- JWT
- bcryptjs
- Multer
- Helmet
- Express Rate Limit

### AI Integration

<p>
  <img src="https://img.shields.io/badge/Google-Gemini-4285F4?style=for-the-badge&logo=googlegemini&logoColor=white" />
  <img src="https://img.shields.io/badge/Groq-AI-F55036?style=for-the-badge" />
  <img src="https://img.shields.io/badge/OpenRouter-AI-6366F1?style=for-the-badge" />
  <img src="https://img.shields.io/badge/Ollama-Local%20AI-black?style=for-the-badge" />
</p>

### Database

- MongoDB
- Mongoose ODM

### Development and Testing

<p>
  <img src="https://skillicons.dev/icons?i=git,github,vscode,bun" alt="Development tools" />
</p>

- Bun
- TypeScript Compiler
- Vitest
- Supertest
- Git
- GitHub Actions

---

## 📂 Project Structure

```text
ContractGuard_AI/
│
├── .github/
│   └── workflows/
│       └── CI workflow files
│
├── backend/
│   └── src/
│       ├── standalone.ts
│       ├── seed.ts
│       └── Backend modules
│
├── frontend/
│   └── src/
│       └── Frontend application
│
├── shared/
│   └── Shared TypeScript contracts,
│       schemas, enums and constants
│
├── database/
│   └── Database documentation and scripts
│
├── docs/
│   └── Architecture and technical documentation
│
├── tests/
│   ├── backend/
│   ├── frontend/
│   └── Integration tests
│
├── scripts/
│   └── Setup, verification and maintenance scripts
│
├── public/
│
├── server.ts
├── package.json
├── bun.lock
├── tsconfig.json
├── vite.config.ts
├── vitest.config.ts
├── .env.example
├── .gitignore
└── README.md
```

---

## 🚀 Getting Started

Follow these steps to run ContractGuardAI locally.

### Prerequisites

Make sure the following tools are installed:

- [Node.js](https://nodejs.org/) 
- [Bun](https://bun.sh/)
- [Git](https://git-scm.com/)
- [MongoDB](https://www.mongodb.com/)

You will also need API credentials for whichever external AI providers you want to use.

### 1. Clone the Repository

```bash
git clone https://github.com/vishnuk885/ContractGuard_AI.git

cd ContractGuard_AI
```

### 2. Install Dependencies

The repository includes a Bun lockfile.

```bash
bun install --frozen-lockfile
```

### 3. Configure Environment Variables

Create a local `.env` file using the example:

```bash
cp .env.example .env
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

### 4. Configure MongoDB

Set your MongoDB connection string in `.env`.

```env
MONGODB_URI=mongodb://127.0.0.1:27017/contractguardai
```

### 5. Configure AI Providers

Add the API keys for the providers you intend to use.

```env
GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=your_groq_api_key
OPENROUTER_API_KEY=your_openrouter_api_key
```

For Ollama, configure the local endpoint and model.

### 6. Start the Application

Run the complete development application:

```bash
bun run dev
```

Or start the frontend and backend separately in different terminals:

**Frontend**

```bash
bun run dev:frontend
```

**Backend**

```bash
bun run dev:backend
```

### 7. Build the Application

```bash
bun run build
```

### 8. Run Tests

```bash
bun test
```

Or use the configured test scripts:

```bash
bun run test
bun run test:backend
bun run test:frontend
```

### 9. Run TypeScript Checks

```bash
bun run lint
```

### 10. Seed the Database

```bash
bun run seed
```

---

## ⚙️ Environment Configuration

Create your `.env` file and configure the following variables.

| Variable | Description |
|---|---|
| `NODE_ENV` | Application environment |
| `PORT` | Backend server port |
| `MONGODB_URI` | MongoDB connection URI |
| `JWT_SECRET` | JWT signing secret |
| `JWT_EXPIRES_IN` | Token expiration |
| `CORS_ORIGIN` | Allowed frontend origin |
| `GEMINI_API_KEY` | Gemini API key |
| `GEMINI_MODEL` | Gemini model identifier |
| `GROQ_API_KEY` | Groq API key |
| `GROQ_MODEL` | Groq model identifier |
| `OPENROUTER_API_KEY` | OpenRouter API key |
| `OPENROUTER_MODEL` | OpenRouter model identifier |
| `OLLAMA_BASE_URL` | Ollama server URL |
| `OLLAMA_MODEL` | Local Ollama model |
| `AI_DEFAULT_MODE` | Default AI operating mode |
| `AI_ROUTING_POLICY` | AI routing policy |
| `AI_FALLBACK_ENABLED` | Enable or disable fallback |
| `AI_MAX_RETRIES` | Maximum AI retries |
| `AI_TIMEOUT_MS` | AI request timeout |
| `MAX_LLM_CONCURRENCY` | Maximum concurrent LLM operations |
| `DEFAULT_MONTHLY_AI_BUDGET` | Default AI budget setting |
| `UPLOAD_MAX_SIZE_MB` | Maximum upload size |
| `UPLOAD_DIR` | Upload directory |
| `VITE_API_URL` | Frontend API base URL |

**Important:** Use the model identifiers supported by your provider account. Never commit real API keys, JWT secrets, or database credentials.

---

## 🧪 Testing and Quality

ContractGuardAI uses Vitest for automated testing and Supertest for HTTP-level testing.

Available commands:

```bash
bun run test
bun run test:backend
bun run test:frontend
bun run lint
bun run build
```

### Continuous Integration

The repository includes a GitHub Actions workflow directory:

```text
.github/workflows/
```

CI can be used to automate installation, validation, testing, and build checks.

---

## 🔒 Security Considerations

Security is important when processing confidential legal documents.

The project includes security-related technologies such as:

- JWT authentication support.
- Password hashing with bcryptjs.
- Request validation with Zod.
- HTTP security headers through Helmet.
- Rate limiting through Express Rate Limit.
- Configurable CORS.
- Environment-based secret management.
- File upload handling.

### Recommended Security Practices

1. Never expose API keys in frontend code.
2. Never commit `.env` files.
3. Use strong, randomly generated JWT secrets.
4. Restrict upload types and file sizes.
5. Validate uploaded document content.
6. Apply access controls to contract data.
7. Avoid logging confidential contract text.
8. Use HTTPS in production.
9. Review provider data-retention and privacy policies before processing sensitive documents.

---

## 📈 Future Enhancements

Potential areas for further development:

- [ ] Advanced contract clause classification.
- [ ] Explainable risk scoring.
- [ ] Clause-level source references.
- [ ] Contract comparison and version tracking.
- [ ] Advanced obligation and deadline tracking.
- [ ] Multi-language contract support.
- [ ] Human-in-the-loop review.
- [ ] Exportable analysis reports.
- [ ] Audit trails for contract analysis.
- [ ] More comprehensive evaluation datasets.
- [ ] Advanced model benchmarking.
- [ ] Production deployment and monitoring.

---

## 🧠 Engineering Principles

ContractGuardAI is organized around several engineering principles:

| Principle | Objective |
|---|---|
| Modularity | Keep application responsibilities separated |
| Provider abstraction | Support multiple AI providers |
| Type safety | Use TypeScript and shared contracts |
| Validation | Validate inputs and structured data |
| Maintainability | Keep code organized and testable |
| Extensibility | Make future integrations easier |
| Security | Protect sensitive information |

---

## 🤝 Contributing

Contributions, suggestions, and improvements are welcome.

1. Fork the repository.
2. Create a feature branch.
3. Implement your changes.
4. Run the relevant tests.
5. Commit your changes.
6. Open a pull request.

```bash
git checkout -b feature/your-feature

git add .

git commit -m "feat: add your feature"

git push origin feature/your-feature
```

---

## ⚖️ Disclaimer

ContractGuardAI is an AI-assisted contract analysis project.

Its outputs may contain inaccuracies, omissions, or incorrect interpretations. AI-generated risk indicators and summaries should not be treated as definitive legal conclusions.

Always consult a qualified legal professional before making legal or contractual decisions.

---

## 👨‍💻 Author

<div align="center">

### Built with curiosity, engineering, and AI.

**Pagadala Vishnu Kumar**

<p>
  <a href="https://github.com/vishnuk885">
    <img src="https://img.shields.io/badge/GitHub-vishnuk885-181717?style=for-the-badge&logo=github" />
  </a>
</p>

</div>

---

<div align="center">

### ⭐ If you find ContractGuardAI interesting, consider starring the repository!

**Making complex contracts easier to understand — one analysis at a time.**

<img src="https://capsule-render.vercel.app/api?type=waving&color=0:0F172A,50:164E63,100:312E81&height=120&section=footer" width="100%" />

</div>
