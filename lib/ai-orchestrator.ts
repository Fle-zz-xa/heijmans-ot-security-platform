/**
 * AI Orchestrator for Heijmans OT Security Platform
 * Uses Ollama (local + cloud) for all AI operations
 * Fallback to Anthropic Claude if configured
 */

const OLLAMA_BASE_URL = process.env.OLLAMA_BASE_URL || 'http://192.168.68.137:11434'
const OLLAMA_CLOUD_URL = process.env.OLLAMA_CLOUD_URL || 'https://api.ollama.ai'

// Model selection based on task
// NUC models: qwen3.5-reasoning:27b (16GB reasoning-optimized), qwen3.5:27b, llama3.1:8b, mistral
const MODEL_CONFIG = {
  // Heavy analysis tasks — use reasoning model for complex compliance analysis
  analysis: {
    primary: 'qwen3.5-reasoning:27b', // Best for NIS2/IEC62443 gap analysis
    fallback: 'qwen3.5:27b',
    temperature: 0.3,
  },
  // Chat and interactive tasks
  chat: {
    primary: 'qwen3.5:27b',
    fallback: 'mistral',
    temperature: 0.7,
  },
  // Quick classification/parsing
  parsing: {
    primary: 'llama3.1:8b',
    fallback: 'mistral',
    temperature: 0.1,
  },
  // SbDD generation — reasoning for complex document synthesis
  sbdd: {
    primary: 'qwen3.5-reasoning:27b', // Best for synthesizing compliance into document
    fallback: 'qwen3.5:27b',
    temperature: 0.5,
  },
  // Gap detection — needs reasoning for complex cross-reference analysis
  gap: {
    primary: 'qwen3.5-reasoning:27b',
    fallback: 'qwen3.5:27b',
    temperature: 0.4,
  },
}

// Agent prompts for each analysis type
export const AGENT_PROMPTS = {
  nis2: (documentContext: string) => `Je bent een NIS2 compliance expert bij Heijmans N.V. Analyseer het volgende projectdocument op NIS2 Art. 21 zorgplicht maatregelen.

Document context:
${documentContext}

Beoordeel voor elke maatregel:
1. Risicoanalyse en informatiebeveiligingsbeleid
2. Incidentbehandeling
3. Bedrijfscontinuïteit en crisismanagement
4. Supply chain security
5. Beveiliging bij verwerving van netwerk- en informatiesystemen
6. Effectiviteitsbeoordeling
7. Cyberhygiëne en training
8. Cryptografie en encryptie
9. Human resources security, toegangsbeleid en assetmanagement
10. Multi-factor authenticatie
11. Beveiligde communicatie

Geef voor elke maatregel:
- Status: voldaan / deels voldaan / niet voldaan / onbekend
- Onderbouwing: citeer relevante teksten uit het document
- Aanbeveling: wat ontbreekt of moet verbeterd worden

Format als JSON array:
[
  {
    "maatregel": "naam",
    "status": "voldaan|deels|niet|onbekend",
    "onderbouwing": "...",
    "citaat": "...",
    "aanbeveling": "..."
  }
]`,

  iec62443: (documentContext: string) => `Je bent een IEC 62443 industrial cybersecurity expert bij Heijmans N.V. Analyseer het projectdocument op IEC 62443 compliance.

Document context:
${documentContext}

Beoordeel de Foundational Requirements (FR1-FR7):
- FR1: Identification & Authentication Control
- FR2: Use Control
- FR3: System Integrity
- FR4: Data Confidentiality
- FR5: Restricted Data Flow
- FR6: Timely Response to Events
- FR7: Resource Availability

Geef voor elke FR:
- Huidige Security Level (SL 0-4)
- Target Security Level (SL 0-4)
- Gap analyse
- Specifieke maatregelen benodigd

Format als JSON array:
[
  {
    "fr": "FR1",
    "naam": "Identification & Authentication Control",
    "huidigSL": 1,
    "targetSL": 2,
    "gap": 1,
    "analyse": "...",
    "maatregelen": ["...", "..."]
  }
]`,

  bestek: (documentContext: string) => `Je bent een OT security requirements analyst bij Heijmans N.V. Analyseer het bestek/projectdocument.

Document context:
${documentContext}

Extraheer:
1. Alle security-relevante eisen en specificaties
2. Verwijzingen naar normen (NIS2, IEC 62443, ISO 27001, etc.)
3. Hardware/software componenten met security impact
4. Netwerksegmentatie eisen
5. Toegangsbeheer eisen
6. Monitoring en logging eisen
7. Certificering eisen

Format als JSON:
{
  "eisen": [
    {
      "id": "EIS-001",
      "beschrijving": "...",
      "bron": "bestek pagina X",
      "categorie": "netwerk|toegang|monitoring|certificering|overig",
      "prioriteit": "hoog|middel|laag"
    }
  ],
  "componenten": [...],
  "normen": [...],
  "conflicten": [
    {
      "beschrijving": "...",
      "eis1": "...",
      "eis2": "...",
      "advies": "..."
    }
  ]
}`,

  gap: (documentContext: string, nis2Result: any, iecResult: any, bestekResult: any) => `Je bent een senior OT security consultant bij Heijmans N.V. Analyseer de compliance resultaten en identificeer gaps en kansen.

Document context:
${documentContext}

NIS2 Resultaat:
${JSON.stringify(nis2Result, null, 2)}

IEC 62443 Resultaat:
${JSON.stringify(iecResult, null, 2)}

Bestek Analyse:
${JSON.stringify(bestekResult, null, 2)}

Genereer:
1. Top 5 kritieke gaps (hoogste risico, moet opgelost worden)
2. Top 5 kansen voor extra werk (pro-actief advies)
3. Compliance samenvatting

Format als JSON:
{
  "kritiekeGaps": [
    {
      "id": "GAP-001",
      "titel": "...",
      "beschrijving": "...",
      "risico": "hoog|middel|laag",
      "norm": "NIS2|IEC62443|Bestek",
      "aanbevolenActie": "...",
      "geschatteInspanning": "uren|dagen|weken"
    }
  ],
  "kansen": [
    {
      "id": "KANS-001",
      "titel": "...",
      "beschrijving": "...",
      "potentieleMeerwerk": "...",
      "onderbouwing": "..."
    }
  ],
  "complianceSamenvatting": {
    "nis2Score": 75,
    "iecScore": 60,
    "bestekCoverage": 85,
    "totaalScore": 73,
    "samenvatting": "..."
  }
}`,
}

interface OllamaResponse {
  model: string
  created_at: string
  message: {
    role: string
    content: string
  }
  done: boolean
}

async function callOllama(
  model: string,
  prompt: string,
  options: { temperature?: number } = {}
): Promise<string> {
  const useCloud = model.includes(':cloud')
  const baseUrl = useCloud ? OLLAMA_CLOUD_URL : OLLAMA_BASE_URL
  const actualModel = model.replace(':cloud', '')

  try {
    const response = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: actualModel,
        messages: [{ role: 'user', content: prompt }],
        stream: false,
        options: {
          temperature: options.temperature ?? 0.5,
        },
      }),
    })

    if (!response.ok) {
      throw new Error(`Ollama error: ${response.status}`)
    }

    const data = (await response.json()) as OllamaResponse
    return data.message.content
  } catch (error) {
    // Fallback to cloud if local fails
    if (!useCloud && process.env.OLLAMA_CLOUD_URL) {
      console.log('Local Ollama failed, trying cloud...')
      return callOllama(`${actualModel}:cloud`, prompt, options)
    }
    throw error
  }
}

function extractJson(text: string): any {
  // Try to find JSON in the response
  const jsonMatch = text.match(/\[[\s\S]*\]|\{[\s\S]*\}/)
  if (jsonMatch) {
    try {
      return JSON.parse(jsonMatch[0])
    } catch {
      // Try to fix common JSON issues
      const fixed = jsonMatch[0]
        .replace(/,\s*]/g, ']')
        .replace(/,\s*}/g, '}')
        .replace(/'/g, '"')
      return JSON.parse(fixed)
    }
  }
  return null
}

export async function runNis2Analysis(documentContext: string): Promise<any> {
  const config = MODEL_CONFIG.analysis
  const prompt = AGENT_PROMPTS.nis2(documentContext)
  
  const response = await callOllama(config.primary, prompt, { temperature: config.temperature })
  return extractJson(response) || { error: 'Could not parse JSON', raw: response }
}

export async function runIec62443Analysis(documentContext: string): Promise<any> {
  const config = MODEL_CONFIG.analysis
  const prompt = AGENT_PROMPTS.iec62443(documentContext)
  
  const response = await callOllama(config.primary, prompt, { temperature: config.temperature })
  return extractJson(response) || { error: 'Could not parse JSON', raw: response }
}

export async function runBestekAnalysis(documentContext: string): Promise<any> {
  const config = MODEL_CONFIG.parsing
  const prompt = AGENT_PROMPTS.bestek(documentContext)
  
  const response = await callOllama(config.primary, prompt, { temperature: config.temperature })
  return extractJson(response) || { error: 'Could not parse JSON', raw: response }
}

export async function runGapAnalysis(
  documentContext: string,
  nis2Result: any,
  iecResult: any,
  bestekResult: any
): Promise<any> {
  const config = MODEL_CONFIG.analysis
  const prompt = AGENT_PROMPTS.gap(documentContext, nis2Result, iecResult, bestekResult)
  
  const response = await callOllama(config.primary, prompt, { temperature: config.temperature })
  return extractJson(response) || { error: 'Could not parse JSON', raw: response }
}

export async function runFullPipeline(documentContext: string): Promise<{
  nis2: any
  iec62443: any
  bestek: any
  gap: any
}> {
  // Run all analyses in parallel
  const [nis2, iec62443, bestek] = await Promise.all([
    runNis2Analysis(documentContext),
    runIec62443Analysis(documentContext),
    runBestekAnalysis(documentContext),
  ])

  // Gap analysis depends on the others
  const gap = await runGapAnalysis(documentContext, nis2, iec62443, bestek)

  return { nis2, iec62443, bestek, gap }
}

export async function chat(
  projectId: string,
  userMessage: string,
  documentContext: string,
  history: Array<{ role: string; content: string }>
): Promise<string> {
  const config = MODEL_CONFIG.chat
  
  const systemPrompt = `Je bent een OT security expert assistent bij Heijmans N.V. Je helpt bij het opstellen van Security by Design Documenten.
Je hebt toegang tot de projectdocumenten van dit specifieke project.
Geef professioneel, onderbouwd advies gebaseerd op NIS2, IEC 62443 en best practices.
Project ID: ${projectId}

Relevante document context:
${documentContext.substring(0, 10000)}`

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-10), // Keep last 10 messages for context
    { role: 'user', content: userMessage },
  ]

  const response = await callOllama(config.primary, messages.map(m => `${m.role}: ${m.content}`).join('\n\n'), {
    temperature: config.temperature,
  })
  
  return response
}

export async function generateSbDD(
  projectData: any,
  analysisResults: { nis2: any; iec62443: any; bestek: any; gap: any }
): Promise<string> {
  const config = MODEL_CONFIG.sbdd
  
  const prompt = `Genereer een volledig Security by Design Document (SbDD) voor het volgende Heijmans project.

Project gegevens:
${JSON.stringify(projectData, null, 2)}

Analyse resultaten:
- NIS2 compliance: ${JSON.stringify(analysisResults.nis2, null, 2)}
- IEC 62443: ${JSON.stringify(analysisResults.iec62443, null, 2)}
- Bestek analyse: ${JSON.stringify(analysisResults.bestek, null, 2)}
- Gap analyse: ${JSON.stringify(analysisResults.gap, null, 2)}

Genereer een professioneel Nederlands SbDD document met:
1. Projectidentificatie
2. Executive Summary
3. NIS2 Compliance Assessment
4. IEC 62443 Assessment
5. Risicomatrix
6. Security Controls per fase
7. Aanbevelingen
8. Distributielijst

Format als Markdown. Gebruik Heijmans huisstijl:
- Headers in #003D7C (blauw)
- Accent in #F36F21 (oranje)
- Professionele toon`

  return await callOllama(config.primary, prompt, { temperature: config.temperature })
}