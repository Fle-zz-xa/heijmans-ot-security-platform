# Technische Architectuurspecificatie: Heijmans OT Security Platform

**Versie:** 1.0
**Datum:** 2026-03-29
**Auteur:** Architect Agent
**Status:** DEFINITIEF — klaar voor dev team
**Input:** PRD v0.1 (Ricardo Mulder)

---

## 1. Definitieve Tech Stack

| Component | Technologie | Versie | Rationale |
|-----------|------------|--------|-----------|
| Framework | Next.js (App Router) | 14.2.x | Server Components, API routes, streaming, ISR — alles-in-een |
| Taal | TypeScript | 5.4.x | Type safety op frontend + backend, Prisma types auto-generated |
| Styling | Tailwind CSS | 3.4.x | Utility-first, Heijmans huisstijl eenvoudig te configureren |
| Component lib | shadcn/ui | latest | Accessible, ongestyled basis, volledige controle over look & feel |
| Database | PostgreSQL | 16.x | JSONB voor analyse-results, row-level security, productie-bewezen |
| ORM | Prisma | 5.x | Type-safe queries, migraties, seeding, introspection |
| Auth | NextAuth.js | 4.24.x | Email/wachtwoord v1, Azure AD provider klaargezet voor v2 |
| AI | Ollama (lokaal + cloud) | qwen3.5:27b, mistral, llama3.1:8b | Lokale modellen op NUC, cloud fallback, gratis, privacy-first |
| Fallback AI | Anthropic Claude API | 2024-01-01 | Alleen als Ollama cloud down is |
| Doc parsing | pdf-parse 1.1.x, mammoth 1.8.x, xlsx 0.18.x | — | Bewezen libs, geen native dependencies |
| File upload | multer 1.4.x + formidable 3.x | — | Streaming upload, size limits, mimetype validation |
| Containerisatie | Docker + docker-compose | 24.x / 2.x | Single-command deploy, reproduceerbaar |
| Reverse proxy | nginx | 1.25.x | TLS termination, rate limiting, static file serving |
| PDF export | @react-pdf/renderer 3.x of puppeteer 22.x | — | SbDD naar PDF, professionele layout |

**Beslissingen:**
- **Geen tRPC** — overkill voor dit project. Gewone Next.js API routes + Zod validatie geeft dezelfde type safety met minder complexiteit.
- **PostgreSQL ipv SQLite** — JSONB voor analyse-resultaten, concurrent writes, row-level security voor sessie-isolatie.
- **Geen S3 in v1** — lokaal filesystem met Docker volume. Pad naar S3 is voorbereid via abstractielaag.

---

## 2. Database Schema

### 2.1 Prisma Schema

```prisma
// prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum UserRole {
  admin
  lead
  engineer
}

enum ProjectStatus {
  draft
  active
  complete
}

enum ParseStatus {
  pending
  processing
  done
  failed
}

enum AgentType {
  nis2
  iec62443
  bestek
  gap
}

enum AnalysisStatus {
  queued
  running
  done
  failed
}

enum ChatRole {
  user
  assistant
}

model User {
  id            String    @id @default(uuid()) @db.Uuid
  email         String    @unique
  name          String
  role          UserRole  @default(engineer)
  azureOid      String?   @map("azure_oid")
  passwordHash  String    @map("password_hash")
  createdAt     DateTime  @default(now()) @map("created_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  projects      Project[]
  auditLogs     AuditLog[]

  @@map("users")
}

model Project {
  id        String        @id @default(uuid()) @db.Uuid
  userId    String        @map("user_id") @db.Uuid
  name      String
  client    String
  status    ProjectStatus @default(draft)
  createdAt DateTime      @default(now()) @map("created_at")
  updatedAt DateTime      @updatedAt @map("updated_at")

  user      User          @relation(fields: [userId], references: [id], onDelete: Cascade)
  documents Document[]
  analyses  Analysis[]
  messages  ChatMessage[]
  sbdds     SbddDocument[]

  @@index([userId])
  @@map("projects")
}

model Document {
  id          String      @id @default(uuid()) @db.Uuid
  projectId   String      @map("project_id") @db.Uuid
  filename    String
  filepath    String
  filetype    String      // pdf, docx, xlsx, txt, zip
  filesize    Int         // bytes
  uploadedAt  DateTime    @default(now()) @map("uploaded_at")
  parseStatus ParseStatus @default(pending)
  parsedText  String?     @map("parsed_text") @db.Text

  project     Project     @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@index([projectId])
  @@map("documents")
}

model Analysis {
  id          String         @id @default(uuid()) @db.Uuid
  projectId   String         @map("project_id") @db.Uuid
  agentType   AgentType      @map("agent_type")
  status      AnalysisStatus @default(queued)
  resultJson  Json?          @map("result_json")
  startedAt   DateTime?      @map("started_at")
  completedAt DateTime?      @map("completed_at")

  project     Project        @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@index([projectId])
  @@index([agentType])
  @@map("analyses")
}

model ChatMessage {
  id           String   @id @default(uuid()) @db.Uuid
  projectId    String   @map("project_id") @db.Uuid
  role         ChatRole
  content      String   @db.Text
  agentContext  Json?   @map("agent_context") // welke agent, welke docs meegestuurd
  createdAt    DateTime @default(now()) @map("created_at")

  project      Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@index([projectId])
  @@map("chat_messages")
}

model SbddDocument {
  id              String   @id @default(uuid()) @db.Uuid
  projectId       String   @map("project_id") @db.Uuid
  version         Int      @default(1)
  markdownContent String   @map("markdown_content") @db.Text
  generatedAt     DateTime @default(now()) @map("generated_at")

  project         Project  @relation(fields: [projectId], references: [id], onDelete: Cascade)

  @@index([projectId])
  @@map("sbdd_documents")
}

model AuditLog {
  id           String   @id @default(uuid()) @db.Uuid
  userId       String?  @map("user_id") @db.Uuid
  action       String   // login, upload, analyse_start, sbdd_generate, etc.
  resourceType String?  @map("resource_type") // project, document, analysis
  resourceId   String?  @map("resource_id") @db.Uuid
  metadata     Json?
  ipAddress    String?  @map("ip_address")
  createdAt    DateTime @default(now()) @map("created_at")

  user         User?    @relation(fields: [userId], references: [id], onDelete: SetNull)

  @@index([userId])
  @@index([createdAt])
  @@map("audit_logs")
}
```

### 2.2 SQL Indexen (automatisch via Prisma + handmatig)

```sql
-- Extra performance indexen (naast Prisma-generated)
CREATE INDEX idx_analyses_project_agent ON analyses(project_id, agent_type);
CREATE INDEX idx_chat_messages_project_created ON chat_messages(project_id, created_at);
CREATE INDEX idx_audit_logs_action ON audit_logs(action, created_at);
```

---

## 3. API Routes

### 3.1 Auth Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| POST | `/api/auth/register` | Nee | `{ email: string, name: string, password: string }` | `{ user: { id, email, name, role } }` |
| POST | `/api/auth/[...nextauth]` | Nee | NextAuth handlers (credentials + azure-ad provider) | Session cookie |
| GET | `/api/auth/session` | Nee | — | `{ user: { id, email, name, role } } \| null` |

### 3.2 Project Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| GET | `/api/projects` | Ja | Query: `?status=active&page=1&limit=20` | `{ projects: Project[], total: number }` |
| POST | `/api/projects` | Ja (lead/admin) | `{ name: string, client: string }` | `{ project: Project }` |
| GET | `/api/projects/:id` | Ja (eigenaar) | — | `{ project: Project & { documents, analyses, sbdds } }` |
| PATCH | `/api/projects/:id` | Ja (eigenaar) | `{ name?, client?, status? }` | `{ project: Project }` |
| DELETE | `/api/projects/:id` | Ja (eigenaar/admin) | — | `{ success: true }` |

### 3.3 Document Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| POST | `/api/projects/:id/documents` | Ja (eigenaar) | `multipart/form-data` (max 50MB, meerdere files) | `{ documents: Document[] }` |
| GET | `/api/projects/:id/documents` | Ja (eigenaar) | — | `{ documents: Document[] }` |
| GET | `/api/projects/:id/documents/:docId/download` | Ja (eigenaar) | — | File stream |
| DELETE | `/api/projects/:id/documents/:docId` | Ja (eigenaar) | — | `{ success: true }` |

### 3.4 Analysis Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| POST | `/api/projects/:id/analyses` | Ja (eigenaar) | `{ agentTypes: AgentType[] }` (default: alle 4) | `{ analyses: Analysis[] }` |
| GET | `/api/projects/:id/analyses` | Ja (eigenaar) | — | `{ analyses: Analysis[] }` |
| GET | `/api/projects/:id/analyses/:analysisId` | Ja (eigenaar) | — | `{ analysis: Analysis }` |
| GET | `/api/projects/:id/analyses/:analysisId/stream` | Ja (eigenaar) | — | `text/event-stream` (SSE) |

### 3.5 Chat Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| GET | `/api/projects/:id/chat` | Ja (eigenaar) | Query: `?limit=50&before=cursor` | `{ messages: ChatMessage[] }` |
| POST | `/api/projects/:id/chat` | Ja (eigenaar) | `{ content: string }` | `text/event-stream` (SSE) — streaming response |

### 3.6 SbDD Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| POST | `/api/projects/:id/sbdd/generate` | Ja (eigenaar) | `{ wizardData?: object }` | `text/event-stream` (SSE) |
| GET | `/api/projects/:id/sbdd` | Ja (eigenaar) | — | `{ versions: SbddDocument[] }` |
| GET | `/api/projects/:id/sbdd/:version` | Ja (eigenaar) | — | `{ sbdd: SbddDocument }` |
| GET | `/api/projects/:id/sbdd/:version/export` | Ja (eigenaar) | Query: `?format=pdf\|docx\|md` | File download |

### 3.7 Admin Routes

| Method | Path | Auth | Request | Response |
|--------|------|------|---------|----------|
| GET | `/api/admin/users` | Ja (admin) | — | `{ users: User[] }` |
| PATCH | `/api/admin/users/:id` | Ja (admin) | `{ role?: UserRole }` | `{ user: User }` |
| GET | `/api/admin/audit-logs` | Ja (admin) | Query: `?action=&userId=&from=&to=&page=1` | `{ logs: AuditLog[], total: number }` |

### 3.8 Request/Response Validatie

Elke route gebruikt Zod schema's:

```typescript
// lib/validations/project.ts
import { z } from 'zod';

export const createProjectSchema = z.object({
  name: z.string().min(2).max(200),
  client: z.string().min(2).max(200),
});

export const updateProjectSchema = z.object({
  name: z.string().min(2).max(200).optional(),
  client: z.string().min(2).max(200).optional(),
  status: z.enum(['draft', 'active', 'complete']).optional(),
});

// lib/validations/analysis.ts
export const startAnalysisSchema = z.object({
  agentTypes: z.array(z.enum(['nis2', 'iec62443', 'bestek', 'gap'])).min(1).default(['nis2', 'iec62443', 'bestek', 'gap']),
});

// lib/validations/chat.ts
export const chatMessageSchema = z.object({
  content: z.string().min(1).max(10000),
});
```

---

## 4. AI Orchestration

### 4.1 Architectuur Overzicht

```
┌─────────────────────────────────────────────────────┐
│                   Client (Browser)                   │
│  POST /api/projects/:id/analyses → start pipeline    │
│  GET  /api/projects/:id/analyses/:id/stream → SSE    │
└──────────────────────┬──────────────────────────────┘
                       │
                       ▼
┌──────────────────────────────────────────────────────┐
│              Analysis Orchestrator                     │
│  lib/ai/orchestrator.ts                               │
│                                                        │
│  1. Haalt parsed_text op van alle project-documenten   │
│  2. Start agents 1-3 PARALLEL (Promise.allSettled)     │
│  3. Wacht op agents 1-3                                │
│  4. Voert output 1-3 samen als input voor agent 4      │
│  5. Streamt voortgang via SSE naar client               │
└──────────────────────────────────────────────────────┘
         │              │              │
         ▼              ▼              ▼
   ┌──────────┐  ┌──────────┐  ┌──────────┐
   │ Agent 1  │  │ Agent 2  │  │ Agent 3  │
   │ NIS2     │  │ IEC62443 │  │ Bestek   │
   │ Scanner  │  │ Scanner  │  │ Analyst  │
   └────┬─────┘  └────┬─────┘  └────┬─────┘
        │              │              │
        └──────────────┼──────────────┘
                       ▼
                 ┌──────────┐
                 │ Agent 4  │
                 │ Gap &    │
                 │ Opport.  │
                 └──────────┘
```

### 4.2 Agent Configuratie

```typescript
// lib/ai/agents.ts

import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

export interface AgentConfig {
  type: AgentType;
  model: string;
  maxTokens: number;
  systemPrompt: string;
}

export const AGENT_CONFIGS: Record<AgentType, AgentConfig> = {
  nis2: {
    type: 'nis2',
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 4096,
    systemPrompt: `Je bent een NIS2 compliance specialist. Je analyseert OT security documenten
tegen de NIS2 richtlijn (EU 2022/2555), specifiek Artikel 21 maatregelen.

Je MOET voor elke maatregel uit Art. 21 lid 2 (a t/m j) beoordelen:
- Status: "voldaan" | "deels" | "niet_voldaan" | "niet_beoordeelbaar"
- Onderbouwing: exacte passage uit het document die je oordeel onderbouwt
- Aanbeveling: wat er moet gebeuren als status niet "voldaan" is

Art. 21 lid 2 maatregelen:
a) Risicoanalysebeleid en beveiliging informatiesystemen
b) Incidentenbehandeling
c) Bedrijfscontinuiteit en crisisbeheer
d) Beveiliging toeleveringsketen
e) Beveiliging bij verwerving, ontwikkeling en onderhoud
f) Beoordeling doeltreffendheid maatregelen
g) Basispraktijken cyberhygiene en opleiding
h) Beleid gebruik cryptografie en encryptie
i) Beveiliging personeel, toegangsbeleid, activabeheer
j) Multi-factor authenticatie en beveiligde communicatie

Antwoord ALTIJD in JSON format:
{
  "measures": [
    {
      "id": "art21_2a",
      "name": "Risicoanalysebeleid",
      "status": "deels",
      "evidence": "Op pagina 12 staat: '...'",
      "recommendation": "Voeg een formeel risicoanalyseproces toe conform..."
    }
  ],
  "overallScore": 0-100,
  "summary": "..."
}`,
  },

  iec62443: {
    type: 'iec62443',
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 4096,
    systemPrompt: `Je bent een IEC 62443 specialist voor industriele automatisering en OT security.
Je analyseert documenten tegen IEC 62443-3-2 (Security Risk Assessment) en IEC 62443-3-3 (System Security Requirements).

Je MOET beoordelen:
1. Zones & Conduits: zijn ze gedefinieerd? Correct?
2. Security Levels (SL-T): zijn target levels vastgesteld per zone?
3. Foundational Requirements (FR1-FR7):
   - FR1: Identification and Authentication Control
   - FR2: Use Control
   - FR3: System Integrity
   - FR4: Data Confidentiality
   - FR5: Restricted Data Flow
   - FR6: Timely Response to Events
   - FR7: Resource Availability

Per FR: status, gaps, aanbeveling.

Antwoord ALTIJD in JSON format:
{
  "zonesAndConduits": {
    "defined": true/false,
    "details": "...",
    "gaps": ["..."]
  },
  "securityLevels": {
    "defined": true/false,
    "targets": [{ "zone": "...", "slTarget": 1-4 }]
  },
  "foundationalRequirements": [
    {
      "id": "FR1",
      "name": "Identification and Authentication Control",
      "status": "voldaan" | "deels" | "niet_voldaan",
      "evidence": "...",
      "gaps": ["..."],
      "recommendations": ["..."]
    }
  ],
  "overallMaturityLevel": 1-4,
  "summary": "..."
}`,
  },

  bestek: {
    type: 'bestek',
    model: 'claude-haiku-4-5-20251001',
    maxTokens: 4096,
    systemPrompt: `Je bent een OT security bestek-analist bij Heijmans. Je leest bestekken,
projecteisen en scope-documenten en extraheert alle security-relevante vereisten.

Je taken:
1. Extraheer elke security-eis uit het bestek (expliciet en impliciet)
2. Classificeer elke eis: fysiek | netwerk | applicatie | procedureel | organisatorisch
3. Match elke eis aan relevante norm (NIS2 / IEC 62443 / anders)
4. Detecteer conflicten (bijv. eis X conflicteert met eis Y)
5. Detecteer ontbrekende eisen (wat zou er moeten staan maar staat er niet)

Antwoord ALTIJD in JSON format:
{
  "extractedRequirements": [
    {
      "id": "REQ-001",
      "text": "Exacte tekst uit bestek",
      "category": "netwerk",
      "normReference": "IEC 62443 FR5",
      "priority": "hoog" | "middel" | "laag"
    }
  ],
  "conflicts": [
    {
      "requirement1": "REQ-001",
      "requirement2": "REQ-005",
      "description": "..."
    }
  ],
  "missingRequirements": [
    {
      "description": "Geen eis voor netwerksegmentatie",
      "normBasis": "IEC 62443 FR5",
      "recommendation": "..."
    }
  ],
  "summary": "..."
}`,
  },

  gap: {
    type: 'gap',
    model: 'claude-sonnet-4-6-20250514',
    maxTokens: 4096,
    systemPrompt: `Je bent de senior OT security adviseur bij Heijmans. Je ontvangt de output
van drie analyse-agents (NIS2, IEC 62443, Bestek) en synthetiseert deze tot:

1. TOP-5 PRIORITAIRE GAPS — de belangrijkste compliance-tekortkomingen
   Per gap: ernst (kritiek/hoog/middel), norm-referentie, aanbevolen actie, geschatte inspanning
2. TOP-5 KANSEN — proactieve aanbevelingen voor extra werk/meerwaarde
   Per kans: business case (waarom), norm-onderbouwing, geschatte omvang
3. RISICOMATRIX — overall risicoprofiel van het project
4. AANBEVOLEN PRIORITEITSVOLGORDE — wat eerst aanpakken

Antwoord ALTIJD in JSON format:
{
  "topGaps": [
    {
      "rank": 1,
      "title": "...",
      "severity": "kritiek",
      "normReference": "NIS2 Art.21(2)(b), IEC 62443 FR6",
      "currentState": "...",
      "requiredState": "...",
      "recommendedAction": "...",
      "estimatedEffort": "40 uur"
    }
  ],
  "topOpportunities": [
    {
      "rank": 1,
      "title": "...",
      "businessCase": "...",
      "normBasis": "...",
      "estimatedScope": "..."
    }
  ],
  "riskMatrix": {
    "overall": "hoog",
    "breakdown": { "kritiek": 2, "hoog": 3, "middel": 5, "laag": 1 }
  },
  "priorityOrder": ["GAP-1", "GAP-3", "GAP-2", "GAP-5", "GAP-4"],
  "executiveSummary": "..."
}`,
  },
};
```

### 4.3 Orchestrator Implementatie

```typescript
// lib/ai/orchestrator.ts

import { prisma } from '@/lib/db';
import { AGENT_CONFIGS, AgentConfig } from './agents';
import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic();

interface StreamCallback {
  onAgentStart: (agentType: string) => void;
  onAgentProgress: (agentType: string, chunk: string) => void;
  onAgentComplete: (agentType: string) => void;
  onAgentError: (agentType: string, error: string) => void;
  onPipelineComplete: () => void;
}

export async function runAnalysisPipeline(
  projectId: string,
  agentTypes: string[],
  callbacks: StreamCallback
) {
  // 1. Haal alle geparseerde documenten op (STRICT: alleen dit project)
  const documents = await prisma.document.findMany({
    where: { projectId, parseStatus: 'done' },
    select: { filename: true, parsedText: true },
  });

  if (documents.length === 0) {
    throw new Error('Geen geparseerde documenten gevonden voor dit project');
  }

  const documentContext = documents
    .map((d) => `--- DOCUMENT: ${d.filename} ---\n${d.parsedText}`)
    .join('\n\n');

  // 2. Maak analysis records aan
  const analyses = await Promise.all(
    agentTypes.map((type) =>
      prisma.analysis.create({
        data: { projectId, agentType: type as any, status: 'queued' },
      })
    )
  );

  // 3. Run agents 1-3 parallel
  const phase1Types = agentTypes.filter((t) => t !== 'gap');
  const phase1Results = await Promise.allSettled(
    phase1Types.map((type) => runAgent(type, documentContext, analyses, callbacks))
  );

  // 4. Als gap agent gevraagd is, run die met output van 1-3
  if (agentTypes.includes('gap')) {
    const priorResults = phase1Results
      .filter((r) => r.status === 'fulfilled')
      .map((r) => (r as PromiseFulfilledResult<any>).value);

    const gapContext = `${documentContext}\n\n--- ANALYSE RESULTATEN ---\n${JSON.stringify(priorResults, null, 2)}`;

    await runAgent('gap', gapContext, analyses, callbacks);
  }

  callbacks.onPipelineComplete();
}

async function runAgent(
  agentType: string,
  context: string,
  analyses: any[],
  callbacks: StreamCallback
): Promise<object> {
  const config = AGENT_CONFIGS[agentType as keyof typeof AGENT_CONFIGS];
  const analysis = analyses.find((a) => a.agentType === agentType);

  callbacks.onAgentStart(agentType);

  await prisma.analysis.update({
    where: { id: analysis.id },
    data: { status: 'running', startedAt: new Date() },
  });

  try {
    let fullResponse = '';

    const stream = anthropic.messages.stream({
      model: config.model,
      max_tokens: config.maxTokens,
      system: config.systemPrompt,
      messages: [
        {
          role: 'user',
          content: `Analyseer de volgende projectdocumenten:\n\n${context}`,
        },
      ],
    });

    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        fullResponse += event.delta.text;
        callbacks.onAgentProgress(agentType, event.delta.text);
      }
    }

    const resultJson = JSON.parse(fullResponse);

    await prisma.analysis.update({
      where: { id: analysis.id },
      data: { status: 'done', resultJson, completedAt: new Date() },
    });

    callbacks.onAgentComplete(agentType);
    return resultJson;
  } catch (error) {
    await prisma.analysis.update({
      where: { id: analysis.id },
      data: { status: 'failed', completedAt: new Date() },
    });

    callbacks.onAgentError(agentType, String(error));
    throw error;
  }
}
```

### 4.4 Context Isolatie

**Harde regel:** elke AI-call ontvangt UITSLUITEND documenten die behoren tot het actieve `projectId`. Dit wordt afgedwongen op 3 niveaus:

1. **Database query**: `WHERE project_id = $projectId` — altijd expliciet gefilterd
2. **Middleware ownership check**: `project.userId === session.user.id` — voordat data wordt opgehaald
3. **No cross-project references**: de prompt bevat geen referenties naar andere projecten

### 4.5 Chat AI Implementatie

```typescript
// lib/ai/chat.ts

export async function streamChatResponse(
  projectId: string,
  userMessage: string,
  onChunk: (text: string) => void
) {
  // Context: alleen documenten + analyses van DIT project
  const [documents, analyses, history] = await Promise.all([
    prisma.document.findMany({
      where: { projectId, parseStatus: 'done' },
      select: { filename: true, parsedText: true },
    }),
    prisma.analysis.findMany({
      where: { projectId, status: 'done' },
      select: { agentType: true, resultJson: true },
    }),
    prisma.chatMessage.findMany({
      where: { projectId },
      orderBy: { createdAt: 'asc' },
      take: 50, // laatste 50 berichten als context
    }),
  ]);

  const systemPrompt = `Je bent de Heijmans OT Security AI-assistent.
Je helpt met vragen over dit specifieke project op basis van de geüploade documenten en analyses.

PROJECTDOCUMENTEN:
${documents.map((d) => `[${d.filename}]: ${d.parsedText?.substring(0, 5000)}`).join('\n\n')}

ANALYSE RESULTATEN:
${analyses.map((a) => `[${a.agentType}]: ${JSON.stringify(a.resultJson)}`).join('\n\n')}

REGELS:
- Beantwoord ALLEEN vragen die relevant zijn voor dit project
- Refereer naar specifieke documenten en passages
- Als je iets niet weet, zeg dat eerlijk
- Je mag proactief verduidelijkingsvragen stellen
- Antwoord in het Nederlands tenzij anders gevraagd`;

  const messages = [
    ...history.map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
    { role: 'user' as const, content: userMessage },
  ];

  const stream = anthropic.messages.stream({
    model: 'claude-sonnet-4-6-20250514',
    max_tokens: 2048,
    system: systemPrompt,
    messages,
  });

  let fullResponse = '';
  for await (const event of stream) {
    if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      fullResponse += event.delta.text;
      onChunk(event.delta.text);
    }
  }

  // Sla beide berichten op
  await prisma.$transaction([
    prisma.chatMessage.create({
      data: { projectId, role: 'user', content: userMessage },
    }),
    prisma.chatMessage.create({
      data: {
        projectId,
        role: 'assistant',
        content: fullResponse,
        agentContext: { model: 'claude-sonnet-4-6-20250514', docsUsed: documents.length },
      },
    }),
  ]);

  return fullResponse;
}
```

---

## 5. Sessie-Isolatie Design

### 5.1 Isolatieniveaus

```
┌─────────────────────────────────────────────────┐
│ NIVEAU 1: Auth Middleware                        │
│ Elke request → sessie validatie → user object    │
│ Geen sessie = 401                                │
├─────────────────────────────────────────────────┤
│ NIVEAU 2: Ownership Middleware                   │
│ /api/projects/:id/* → project.userId === user.id │
│ Niet eigenaar = 403                              │
├─────────────────────────────────────────────────┤
│ NIVEAU 3: Query Scoping                          │
│ Alle Prisma queries bevatten WHERE project_id =  │
│ Nooit een query zonder project-scope             │
├─────────────────────────────────────────────────┤
│ NIVEAU 4: File System Isolation                  │
│ Uploads: /data/uploads/{projectId}/{filename}    │
│ Geen directory traversal mogelijk (path.resolve) │
├─────────────────────────────────────────────────┤
│ NIVEAU 5: AI Context Isolation                   │
│ Claude ontvangt alleen docs van actief project   │
│ Geen cross-project context in prompt             │
└─────────────────────────────────────────────────┘
```

### 5.2 Middleware Implementatie

```typescript
// lib/middleware/auth.ts

import { getServerSession } from 'next-auth';
import { authOptions } from '@/app/api/auth/[...nextauth]/options';
import { prisma } from '@/lib/db';
import { NextRequest, NextResponse } from 'next/server';

export async function withAuth(
  req: NextRequest,
  handler: (req: NextRequest, user: SessionUser) => Promise<NextResponse>
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  return handler(req, session.user);
}

export async function withProjectOwnership(
  req: NextRequest,
  projectId: string,
  handler: (req: NextRequest, user: SessionUser, project: Project) => Promise<NextResponse>
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const project = await prisma.project.findUnique({ where: { id: projectId } });

  if (!project) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // Eigenaar OF admin
  if (project.userId !== session.user.id && session.user.role !== 'admin') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  return handler(req, session.user, project);
}
```

### 5.3 File System Isolatie

```typescript
// lib/storage.ts

import path from 'path';
import fs from 'fs/promises';

const UPLOAD_ROOT = process.env.UPLOAD_DIR || '/data/uploads';

export function getProjectUploadDir(projectId: string): string {
  // Voorkom directory traversal
  const sanitized = projectId.replace(/[^a-f0-9-]/g, '');
  return path.resolve(UPLOAD_ROOT, sanitized);
}

export async function saveUploadedFile(
  projectId: string,
  filename: string,
  buffer: Buffer
): Promise<string> {
  const dir = getProjectUploadDir(projectId);
  await fs.mkdir(dir, { recursive: true });

  // Sanitize filename
  const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  const filepath = path.join(dir, `${Date.now()}_${safeName}`);

  // Verify resolved path is within upload root
  if (!filepath.startsWith(path.resolve(UPLOAD_ROOT))) {
    throw new Error('Invalid file path');
  }

  await fs.writeFile(filepath, buffer);
  return filepath;
}

export async function deleteProjectFiles(projectId: string): Promise<void> {
  const dir = getProjectUploadDir(projectId);
  await fs.rm(dir, { recursive: true, force: true });
}
```

---

## 6. Frontend Routes & Componenten

### 6.1 Route Structuur

```
app/
├── (auth)/
│   ├── login/page.tsx            → Login formulier
│   └── register/page.tsx         → Registratie formulier
├── (dashboard)/
│   ├── layout.tsx                → Sidebar + topbar, auth guard
│   ├── page.tsx                  → Redirect naar /projects
│   ├── projects/
│   │   ├── page.tsx              → Project overzicht (lijst + nieuw)
│   │   └── [id]/
│   │       ├── page.tsx          → Project detail (tabs: overview, docs, analyse, chat, sbdd)
│   │       ├── documents/page.tsx → Upload + document lijst
│   │       ├── analysis/page.tsx  → Analyse resultaten per agent
│   │       ├── chat/page.tsx      → Chat interface
│   │       └── sbdd/page.tsx      → SbDD generator + versies
│   └── admin/
│       ├── users/page.tsx        → Gebruikersbeheer (admin only)
│       └── audit/page.tsx        → Audit log viewer (admin only)
├── docs/page.tsx                 → Documentatie (publiek)
├── layout.tsx                    → Root layout (fonts, theme provider)
└── page.tsx                      → Landing/redirect
```

### 6.2 Kerncomponenten

```
components/
├── layout/
│   ├── Sidebar.tsx               → Navigatie sidebar (Heijmans blauw)
│   ├── Topbar.tsx                → Breadcrumbs + user menu
│   └── AuthGuard.tsx             → Sessie check wrapper
├── projects/
│   ├── ProjectCard.tsx           → Card in overzicht
│   ├── ProjectCreateDialog.tsx   → Modal: naam + klant
│   └── ProjectStatusBadge.tsx    → Status pill (draft/active/complete)
├── documents/
│   ├── FileUploadZone.tsx        → Drag & drop upload area
│   ├── DocumentList.tsx          → Tabel met bestanden + parse status
│   └── DocumentPreview.tsx       → Parsed text preview
├── analysis/
│   ├── AnalysisDashboard.tsx     → Overzicht alle agents + status
│   ├── AgentResultCard.tsx       → Resultaat per agent (collapsible)
│   ├── NIS2ResultView.tsx        → Art.21 maatregelen tabel
│   ├── IEC62443ResultView.tsx    → FR1-7 + zones view
│   ├── BestekResultView.tsx      → Requirements + conflicts
│   ├── GapResultView.tsx         → Top-5 gaps + kansen
│   └── AnalysisProgress.tsx      → SSE progress indicator per agent
├── chat/
│   ├── ChatWindow.tsx            → Volledige chat interface
│   ├── ChatMessage.tsx           → Enkel bericht (user/assistant)
│   ├── ChatInput.tsx             → Input + send button
│   └── StreamingMessage.tsx      → Typend bericht (SSE)
├── sbdd/
│   ├── SbddWizard.tsx           → 14-stappen wizard
│   ├── SbddPreview.tsx          → Markdown preview
│   ├── SbddVersionList.tsx      → Versie dropdown
│   └── ExportButton.tsx         → PDF/DOCX/MD download
└── ui/                          → shadcn/ui componenten
    ├── button.tsx
    ├── card.tsx
    ├── dialog.tsx
    ├── input.tsx
    ├── badge.tsx
    ├── table.tsx
    ├── tabs.tsx
    ├── textarea.tsx
    ├── toast.tsx
    ├── dropdown-menu.tsx
    ├── progress.tsx
    ├── skeleton.tsx
    └── scroll-area.tsx
```

### 6.3 Heijmans Theme Configuratie

```typescript
// tailwind.config.ts
import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: ['class'],
  content: ['./app/**/*.{ts,tsx}', './components/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        heijmans: {
          blue: '#003D7C',
          'blue-light': '#0055A4',
          'blue-dark': '#002B57',
          orange: '#F36F21',
          'orange-light': '#F5893E',
          gray: {
            50: '#F5F5F5',
            100: '#E8E8E8',
            200: '#D1D1D1',
            800: '#333333',
            900: '#1A1A1A',
          },
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        xl: '0.75rem',
        '2xl': '1rem',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
};

export default config;
```

---

## 7. Security Design

### 7.1 Upload Security

```typescript
// lib/upload-security.ts

import { lookup } from 'mime-types';

const ALLOWED_MIMES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // docx
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',       // xlsx
  'text/plain',
  'application/zip',
]);

const MAX_FILE_SIZE = 50 * 1024 * 1024;  // 50MB
const MAX_FILES_PER_UPLOAD = 20;

export function validateUpload(file: { name: string; size: number; type: string }) {
  // 1. Bestandsgrootte
  if (file.size > MAX_FILE_SIZE) {
    throw new Error(`Bestand ${file.name} is groter dan 50MB`);
  }

  // 2. MIME type check (header-based, niet alleen extensie)
  if (!ALLOWED_MIMES.has(file.type)) {
    throw new Error(`Bestandstype ${file.type} niet toegestaan`);
  }

  // 3. Extensie check (dubbele verificatie)
  const ext = file.name.split('.').pop()?.toLowerCase();
  const allowedExts = new Set(['pdf', 'docx', 'xlsx', 'txt', 'zip']);
  if (!ext || !allowedExts.has(ext)) {
    throw new Error(`Extensie .${ext} niet toegestaan`);
  }

  // 4. Filename sanitization (geen path traversal)
  if (file.name.includes('..') || file.name.includes('/') || file.name.includes('\\')) {
    throw new Error('Ongeldige bestandsnaam');
  }
}
```

### 7.2 API Middleware Stack

```typescript
// middleware.ts (Next.js root middleware)

import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { getToken } from 'next-auth/jwt';

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Publieke routes
  if (
    pathname.startsWith('/api/auth') ||
    pathname === '/docs' ||
    pathname.startsWith('/_next') ||
    pathname === '/login' ||
    pathname === '/register'
  ) {
    return NextResponse.next();
  }

  // Auth check voor /api/* en /projects/*
  if (pathname.startsWith('/api/') || pathname.startsWith('/projects')) {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    if (!token) {
      if (pathname.startsWith('/api/')) {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }
      return NextResponse.redirect(new URL('/login', req.url));
    }
  }

  // Admin routes
  if (pathname.startsWith('/admin') || pathname.startsWith('/api/admin')) {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });
    if (token?.role !== 'admin') {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  }

  // Security headers
  const response = NextResponse.next();
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self';"
  );

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
```

### 7.3 CSRF Protection

NextAuth.js handelt CSRF automatisch af via dubbele cookie-verificatie. Voor custom API routes:

```typescript
// lib/middleware/csrf.ts

import { randomBytes } from 'crypto';

export function generateCsrfToken(): string {
  return randomBytes(32).toString('hex');
}

export function validateCsrfToken(req: NextRequest): boolean {
  const headerToken = req.headers.get('x-csrf-token');
  const cookieToken = req.cookies.get('csrf-token')?.value;
  return !!headerToken && headerToken === cookieToken;
}
```

### 7.4 Rate Limiting

```typescript
// lib/middleware/rate-limit.ts

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(
  key: string,
  limit: number = 60,
  windowMs: number = 60_000
): { success: boolean; remaining: number } {
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + windowMs });
    return { success: true, remaining: limit - 1 };
  }

  if (entry.count >= limit) {
    return { success: false, remaining: 0 };
  }

  entry.count++;
  return { success: true, remaining: limit - entry.count };
}

// Gebruik in API routes:
// const { success } = rateLimit(`${userId}:${pathname}`, 30, 60_000);
// if (!success) return NextResponse.json({ error: 'Too many requests' }, { status: 429 });
```

### 7.5 Password Hashing

```typescript
// lib/auth/password.ts
import bcrypt from 'bcryptjs';

const SALT_ROUNDS = 12;

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, SALT_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}
```

---

## 8. Docker Deployment

### 8.1 docker-compose.yml

```yaml
version: '3.8'

services:
  app:
    build:
      context: .
      dockerfile: Dockerfile
    container_name: heijmans-ot-platform
    restart: unless-stopped
    ports:
      - '3000:3000'
    environment:
      - DATABASE_URL=postgresql://heijmans:${DB_PASSWORD}@db:5432/ot_security
      - NEXTAUTH_URL=${NEXTAUTH_URL}
      - NEXTAUTH_SECRET=${NEXTAUTH_SECRET}
      - ANTHROPIC_API_KEY=${ANTHROPIC_API_KEY}
      - UPLOAD_DIR=/data/uploads
      - NODE_ENV=production
    volumes:
      - upload-data:/data/uploads
    depends_on:
      db:
        condition: service_healthy
    networks:
      - internal

  db:
    image: postgres:16-alpine
    container_name: heijmans-ot-db
    restart: unless-stopped
    environment:
      - POSTGRES_USER=heijmans
      - POSTGRES_PASSWORD=${DB_PASSWORD}
      - POSTGRES_DB=ot_security
    volumes:
      - pg-data:/var/lib/postgresql/data
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U heijmans -d ot_security']
      interval: 5s
      timeout: 5s
      retries: 5
    networks:
      - internal

  nginx:
    image: nginx:1.25-alpine
    container_name: heijmans-ot-nginx
    restart: unless-stopped
    ports:
      - '80:80'
      - '443:443'
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
      - ./nginx/ssl:/etc/nginx/ssl:ro
      - certbot-webroot:/var/www/certbot:ro
    depends_on:
      - app
    networks:
      - internal

  certbot:
    image: certbot/certbot
    container_name: heijmans-ot-certbot
    volumes:
      - ./nginx/ssl:/etc/letsencrypt
      - certbot-webroot:/var/www/certbot
    entrypoint: "/bin/sh -c 'trap exit TERM; while :; do certbot renew; sleep 12h & wait $${!}; done'"

volumes:
  pg-data:
  upload-data:
  certbot-webroot:

networks:
  internal:
    driver: bridge
```

### 8.2 Dockerfile

```dockerfile
FROM node:20-alpine AS base

FROM base AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma/
RUN npm ci --only=production

FROM base AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate
RUN npm run build

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

RUN mkdir -p /data/uploads && chown nextjs:nodejs /data/uploads

USER nextjs
EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["sh", "-c", "npx prisma migrate deploy && node server.js"]
```

### 8.3 nginx.conf

```nginx
worker_processes auto;
events { worker_connections 1024; }

http {
    include       /etc/nginx/mime.types;
    default_type  application/octet-stream;

    # Logging
    access_log /var/log/nginx/access.log;
    error_log  /var/log/nginx/error.log;

    # Security
    server_tokens off;

    # Upload limits
    client_max_body_size 55M;

    # Rate limiting
    limit_req_zone $binary_remote_addr zone=api:10m rate=30r/s;
    limit_req_zone $binary_remote_addr zone=upload:10m rate=5r/m;
    limit_req_zone $binary_remote_addr zone=auth:10m rate=10r/m;

    # Gzip
    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml;

    # Redirect HTTP → HTTPS
    server {
        listen 80;
        server_name ot-security.heijmans.openclaw.nl;

        location /.well-known/acme-challenge/ {
            root /var/www/certbot;
        }

        location / {
            return 301 https://$host$request_uri;
        }
    }

    # HTTPS
    server {
        listen 443 ssl http2;
        server_name ot-security.heijmans.openclaw.nl;

        ssl_certificate     /etc/nginx/ssl/live/ot-security.heijmans.openclaw.nl/fullchain.pem;
        ssl_certificate_key /etc/nginx/ssl/live/ot-security.heijmans.openclaw.nl/privkey.pem;
        ssl_protocols       TLSv1.2 TLSv1.3;
        ssl_ciphers         HIGH:!aNULL:!MD5;

        # Security headers
        add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header X-Frame-Options "DENY" always;
        add_header X-XSS-Protection "1; mode=block" always;

        # API rate limiting
        location /api/auth/ {
            limit_req zone=auth burst=5 nodelay;
            proxy_pass http://app:3000;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        location /api/projects/*/documents {
            limit_req zone=upload burst=3 nodelay;
            proxy_pass http://app:3000;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        # SSE endpoints (no buffering)
        location ~ /api/projects/.*/analyses/.*/stream {
            proxy_pass http://app:3000;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header Connection '';
            proxy_http_version 1.1;
            proxy_buffering off;
            proxy_cache off;
            chunked_transfer_encoding off;
        }

        location ~ /api/projects/.*/chat {
            proxy_pass http://app:3000;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header Connection '';
            proxy_http_version 1.1;
            proxy_buffering off;
            proxy_cache off;
        }

        # Default API
        location /api/ {
            limit_req zone=api burst=20 nodelay;
            proxy_pass http://app:3000;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }

        # Next.js app
        location / {
            proxy_pass http://app:3000;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
            proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
            proxy_set_header X-Forwarded-Proto $scheme;
        }
    }
}
```

### 8.4 Environment Variables

```bash
# .env.example

# Database
DATABASE_URL=postgresql://heijmans:CHANGE_ME@db:5432/ot_security
DB_PASSWORD=CHANGE_ME

# NextAuth
NEXTAUTH_URL=https://ot-security.heijmans.openclaw.nl
NEXTAUTH_SECRET=GENERATE_WITH_openssl_rand_-base64_32

# Anthropic
ANTHROPIC_API_KEY=sk-ant-...

# Azure AD (v2 - voorbereid, niet actief)
# AZURE_AD_CLIENT_ID=
# AZURE_AD_CLIENT_SECRET=
# AZURE_AD_TENANT_ID=

# File Storage
UPLOAD_DIR=/data/uploads

# App
NODE_ENV=production
```

---

## 9. Volledige Directory Tree

```
heijmans-ot-security-platform/
├── .env.example
├── .env.local                    # Lokaal (git-ignored)
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── next.config.ts
├── package.json
├── tsconfig.json
├── tailwind.config.ts
├── postcss.config.mjs
├── middleware.ts                  # Root Next.js middleware (auth + headers)
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   └── seed.ts                   # Admin user + demo data
├── nginx/
│   ├── nginx.conf
│   └── ssl/                      # Certbot certs (git-ignored)
├── public/
│   ├── heijmans-logo.svg
│   └── favicon.ico
├── app/
│   ├── layout.tsx                # Root: fonts, providers, metadata
│   ├── page.tsx                  # Landing → redirect naar /login of /projects
│   ├── globals.css               # Tailwind imports + Heijmans theme vars
│   ├── (auth)/
│   │   ├── layout.tsx            # Centered card layout
│   │   ├── login/
│   │   │   └── page.tsx
│   │   └── register/
│   │       └── page.tsx
│   ├── (dashboard)/
│   │   ├── layout.tsx            # Sidebar + topbar + auth guard
│   │   ├── page.tsx              # Redirect → /projects
│   │   ├── projects/
│   │   │   ├── page.tsx          # Project list + create
│   │   │   └── [id]/
│   │   │       ├── page.tsx      # Project overview (tabbed)
│   │   │       ├── documents/
│   │   │       │   └── page.tsx
│   │   │       ├── analysis/
│   │   │       │   └── page.tsx
│   │   │       ├── chat/
│   │   │       │   └── page.tsx
│   │   │       └── sbdd/
│   │   │           └── page.tsx
│   │   └── admin/
│   │       ├── users/
│   │       │   └── page.tsx
│   │       └── audit/
│   │           └── page.tsx
│   ├── docs/
│   │   └── page.tsx              # Publieke documentatie
│   └── api/
│       ├── auth/
│       │   └── [...nextauth]/
│       │       ├── route.ts
│       │       └── options.ts    # NextAuth config (credentials + azure-ad)
│       ├── projects/
│       │   ├── route.ts          # GET (list), POST (create)
│       │   └── [id]/
│       │       ├── route.ts      # GET, PATCH, DELETE
│       │       ├── documents/
│       │       │   ├── route.ts  # GET (list), POST (upload)
│       │       │   └── [docId]/
│       │       │       ├── route.ts      # DELETE
│       │       │       └── download/
│       │       │           └── route.ts  # GET (file stream)
│       │       ├── analyses/
│       │       │   ├── route.ts  # GET (list), POST (start pipeline)
│       │       │   └── [analysisId]/
│       │       │       ├── route.ts      # GET
│       │       │       └── stream/
│       │       │           └── route.ts  # GET (SSE)
│       │       ├── chat/
│       │       │   └── route.ts  # GET (history), POST (send → SSE)
│       │       └── sbdd/
│       │           ├── route.ts  # GET (versions)
│       │           ├── generate/
│       │           │   └── route.ts  # POST (generate → SSE)
│       │           └── [version]/
│       │               ├── route.ts      # GET
│       │               └── export/
│       │                   └── route.ts  # GET (?format=pdf|docx|md)
│       └── admin/
│           ├── users/
│           │   ├── route.ts      # GET (list)
│           │   └── [id]/
│           │       └── route.ts  # PATCH (role update)
│           └── audit-logs/
│               └── route.ts      # GET (paginated)
├── components/
│   ├── layout/
│   │   ├── Sidebar.tsx
│   │   ├── Topbar.tsx
│   │   └── AuthGuard.tsx
│   ├── projects/
│   │   ├── ProjectCard.tsx
│   │   ├── ProjectCreateDialog.tsx
│   │   └── ProjectStatusBadge.tsx
│   ├── documents/
│   │   ├── FileUploadZone.tsx
│   │   ├── DocumentList.tsx
│   │   └── DocumentPreview.tsx
│   ├── analysis/
│   │   ├── AnalysisDashboard.tsx
│   │   ├── AgentResultCard.tsx
│   │   ├── NIS2ResultView.tsx
│   │   ├── IEC62443ResultView.tsx
│   │   ├── BestekResultView.tsx
│   │   ├── GapResultView.tsx
│   │   └── AnalysisProgress.tsx
│   ├── chat/
│   │   ├── ChatWindow.tsx
│   │   ├── ChatMessage.tsx
│   │   ├── ChatInput.tsx
│   │   └── StreamingMessage.tsx
│   ├── sbdd/
│   │   ├── SbddWizard.tsx
│   │   ├── SbddPreview.tsx
│   │   ├── SbddVersionList.tsx
│   │   └── ExportButton.tsx
│   └── ui/                       # shadcn/ui (geinstalleerd via CLI)
│       ├── button.tsx
│       ├── card.tsx
│       ├── dialog.tsx
│       ├── input.tsx
│       ├── badge.tsx
│       ├── table.tsx
│       ├── tabs.tsx
│       ├── textarea.tsx
│       ├── toast.tsx
│       ├── dropdown-menu.tsx
│       ├── progress.tsx
│       ├── skeleton.tsx
│       └── scroll-area.tsx
├── lib/
│   ├── db.ts                     # Prisma client singleton
│   ├── validations/
│   │   ├── project.ts            # Zod schemas
│   │   ├── analysis.ts
│   │   ├── chat.ts
│   │   └── auth.ts
│   ├── middleware/
│   │   ├── auth.ts               # withAuth, withProjectOwnership
│   │   ├── csrf.ts
│   │   └── rate-limit.ts
│   ├── ai/
│   │   ├── agents.ts             # Agent configs + prompt templates
│   │   ├── orchestrator.ts       # Pipeline runner
│   │   ├── chat.ts               # Chat AI logic
│   │   └── sbdd-generator.ts     # SbDD generation logic
│   ├── parsers/
│   │   ├── index.ts              # Router: filetype → parser
│   │   ├── pdf-parser.ts
│   │   ├── docx-parser.ts
│   │   ├── xlsx-parser.ts
│   │   ├── txt-parser.ts
│   │   └── zip-parser.ts         # Extracts + parses contents
│   ├── storage.ts                # File system abstraction
│   ├── audit.ts                  # Audit log helper
│   └── auth/
│       └── password.ts           # bcrypt hash/verify
├── hooks/
│   ├── useProjects.ts            # SWR/React Query hooks
│   ├── useDocuments.ts
│   ├── useAnalysis.ts
│   ├── useChat.ts
│   └── useSSE.ts                 # Generic SSE hook
└── types/
    ├── index.ts                  # Shared TypeScript types
    └── api.ts                    # API request/response types
```

---

## 10. Development Fases

### Fase 1 — Fundament (Week 1-2)

**Doel:** Werkend project met auth, database, en basic UI.

| Taak | Verantwoordelijk | Omschrijving |
|------|-------------------|-------------|
| 1.1 | Backend | Next.js 14 project setup, TypeScript config, Tailwind + shadcn/ui init |
| 1.2 | Backend | Prisma schema, PostgreSQL setup, `prisma migrate dev`, seed script |
| 1.3 | Backend | NextAuth.js: credentials provider, sessie management, register route |
| 1.4 | Backend | Root middleware: auth guard, security headers |
| 1.5 | Frontend | Login + register pagina's (Heijmans huisstijl) |
| 1.6 | Frontend | Dashboard layout: sidebar, topbar, auth guard component |
| 1.7 | Frontend | Project CRUD: lijst, aanmaken, detail view (zonder analyses) |
| 1.8 | DevOps | Dockerfile, docker-compose.yml, lokaal draaiend |

**Milestone:** Inloggen, project aanmaken, terug navigeren — werkend in Docker.

### Fase 2 — Document Pipeline (Week 3-4)

**Doel:** Upload, parsing, en opslag van projectdocumenten.

| Taak | Verantwoordelijk | Omschrijving |
|------|-------------------|-------------|
| 2.1 | Backend | Upload API route: multipart, validatie, opslag in project-dir |
| 2.2 | Backend | Document parsers: PDF (pdf-parse), DOCX (mammoth), XLSX (xlsx), TXT |
| 2.3 | Backend | ZIP extractor: unzip → parse elk bestand |
| 2.4 | Backend | Parse pipeline: upload → queue → parse → update status |
| 2.5 | Frontend | FileUploadZone: drag & drop, progress, bestandslijst |
| 2.6 | Frontend | DocumentList: tabel met naam, type, grootte, parse-status |
| 2.7 | Backend | File download route + delete route |
| 2.8 | Security | Upload security: mime check, size limit, path traversal prevention |

**Milestone:** Documenten uploaden, parsen, en terugzien per project.

### Fase 3 — AI Agents & Chat (Week 5-7)

**Doel:** Alle 4 agents werkend, chat interface, SSE streaming.

| Taak | Verantwoordelijk | Omschrijving |
|------|-------------------|-------------|
| 3.1 | AI/Backend | Agent configs: prompt templates voor NIS2, IEC 62443, Bestek, Gap |
| 3.2 | AI/Backend | Orchestrator: parallel agents 1-3, sequentieel agent 4 |
| 3.3 | Backend | SSE streaming endpoint voor analyse voortgang |
| 3.4 | Frontend | AnalysisDashboard: start-knop, voortgang per agent |
| 3.5 | Frontend | Resultaat views: NIS2 tabel, IEC 62443 FR-view, Bestek lijst, Gap overzicht |
| 3.6 | AI/Backend | Chat AI: context building, streaming response |
| 3.7 | Frontend | ChatWindow: berichten, streaming, scroll, input |
| 3.8 | Backend | Chat history: opslaan, ophalen, paginatie |
| 3.9 | Testing | Prompt tuning: test met echte Heijmans documenten (geanonimiseerd) |

**Milestone:** Documenten uploaden → analyse starten → resultaten zien → chatten over project.

### Fase 4 — SbDD, Polish & Deploy (Week 8-10)

**Doel:** SbDD generator, export, admin panel, deployment.

| Taak | Verantwoordelijk | Omschrijving |
|------|-------------------|-------------|
| 4.1 | AI/Backend | SbDD generator: 14-stappen wizard → markdown → opslaan |
| 4.2 | Backend | Export: markdown → PDF (puppeteer/react-pdf), DOCX |
| 4.3 | Frontend | SbDD wizard UI, preview, versie-selectie, download |
| 4.4 | Backend | Admin panel: gebruikersbeheer, audit log viewer |
| 4.5 | Frontend | Admin pagina's: users tabel, audit log tabel met filters |
| 4.6 | Frontend | /docs pagina: hoe werkt het, agents uitleg, FAQ, versiehistorie |
| 4.7 | Backend | Audit logging: alle acties loggen (login, upload, analyse, etc.) |
| 4.8 | DevOps | Nginx config, TLS via Let's Encrypt, deploy naar Hetzner VPS |
| 4.9 | Security | Guardian review: OWASP check, rate limiting, headers, isolatie |
| 4.10 | QA | End-to-end test: volledig scenario met echte documenten |

**Milestone:** Productie-ready platform op HTTPS, toegankelijk via URL.

---

## Appendix A: Document Parser Router

```typescript
// lib/parsers/index.ts

import { parsePdf } from './pdf-parser';
import { parseDocx } from './docx-parser';
import { parseXlsx } from './xlsx-parser';
import { parseTxt } from './txt-parser';
import { parseZip } from './zip-parser';

type Parser = (filepath: string) => Promise<string>;

const PARSERS: Record<string, Parser> = {
  pdf: parsePdf,
  docx: parseDocx,
  xlsx: parseXlsx,
  txt: parseTxt,
  zip: parseZip,
};

export async function parseDocument(filepath: string, filetype: string): Promise<string> {
  const parser = PARSERS[filetype.toLowerCase()];
  if (!parser) {
    throw new Error(`Unsupported filetype: ${filetype}`);
  }
  return parser(filepath);
}

// lib/parsers/pdf-parser.ts
import pdf from 'pdf-parse';
import fs from 'fs/promises';

export async function parsePdf(filepath: string): Promise<string> {
  const buffer = await fs.readFile(filepath);
  const data = await pdf(buffer);
  return data.text;
}

// lib/parsers/docx-parser.ts
import mammoth from 'mammoth';

export async function parseDocx(filepath: string): Promise<string> {
  const result = await mammoth.extractRawText({ path: filepath });
  return result.value;
}

// lib/parsers/xlsx-parser.ts
import XLSX from 'xlsx';

export async function parseXlsx(filepath: string): Promise<string> {
  const workbook = XLSX.readFile(filepath);
  const sheets = workbook.SheetNames.map((name) => {
    const sheet = workbook.Sheets[name];
    return `--- Sheet: ${name} ---\n${XLSX.utils.sheet_to_csv(sheet)}`;
  });
  return sheets.join('\n\n');
}
```

## Appendix B: Audit Log Helper

```typescript
// lib/audit.ts

import { prisma } from './db';

export async function logAudit(params: {
  userId?: string;
  action: string;
  resourceType?: string;
  resourceId?: string;
  metadata?: object;
  ipAddress?: string;
}) {
  await prisma.auditLog.create({ data: params });
}

// Gebruik:
// await logAudit({
//   userId: session.user.id,
//   action: 'project.create',
//   resourceType: 'project',
//   resourceId: project.id,
//   ipAddress: req.headers.get('x-real-ip') || 'unknown',
// });
```

## Appendix C: SSE Helper

```typescript
// lib/sse.ts

export function createSSEStream() {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController;

  const stream = new ReadableStream({
    start(c) { controller = c; },
  });

  function send(event: string, data: object | string) {
    const payload = typeof data === 'string' ? data : JSON.stringify(data);
    controller.enqueue(encoder.encode(`event: ${event}\ndata: ${payload}\n\n`));
  }

  function close() {
    controller.close();
  }

  return {
    stream,
    send,
    close,
    response: new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
      },
    }),
  };
}
```

---

**Einde architectuurspecificatie.**

Dit document is de bouwspec. Elke developer kan hiermee aan de slag zonder verdere verduidelijking nodig te hebben. Alle code snippets zijn productie-ready startpunten, niet pseudocode.
