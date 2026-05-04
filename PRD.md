# PRD: Heijmans OT Security Platform
**Versie:** 0.1 (Dev Team input)
**Datum:** 2026-03-29
**Opdrachtgever:** Ricardo Mulder — Senior Project Leader OT Security, Heijmans N.V.
**Status:** ARCHITECT REVIEW GEVRAAGD

---

## 1. Doelstelling

Een volledig webplatform waarmee Heijmans OT Security medewerkers:
1. Projectdocumenten (bestek, tekeningen, bestaande plannen) uploaden
2. AI laat die automatisch analyseren tegen NIS2, IEC 62443 en projectvereisten
3. Een compliant Security by Design Document (SbDD) laten genereren
4. Via een ingebouwde chat met AI verduidelijkingsvragen stellen / beantwoorden
5. Adviezen + onderbouwing + gedetecteerde gaps terugkrijgen
6. Alles terug kunnen vinden per project/sessie

Het systeem moet Heijmans helpen om:
- Sneller compliant SbDD's te leveren
- Gaps en kansen in klantprojecten te detecteren
- Adviezen automatisch te onderbouwen
- Meer werk te genereren via pro-actieve aanbevelingen

---

## 2. Gebruikers

| Rol | Omschrijving |
|-----|-------------|
| OT Security Lead | Hoofdgebruiker — maakt projecten, uploadt documenten, valideert output |
| Project Engineer | Kan projecten inzien en chatten, niet aanmaken |
| (Toekomst) Klant viewer | Read-only toegang tot gedeeld rapport |

**Login:** Voorlopig sessie-based registratie (email + naam). Azure AD SSO klaarzetten als optie, maar niet vereist voor v1.

---

## 3. Kernfunctionaliteiten (MVP)

### 3.1 Project Dashboard
- Overzicht van alle eigen projecten (naam, klant, status, datum)
- Nieuw project aanmaken
- Terug kunnen keren naar lopend project

### 3.2 Document Upload
- Upload meerdere bestanden of ZIP
- Ondersteunde formaten: PDF, DOCX, XLSX, TXT, ZIP
- Bestanden worden per sessie/project opgeslagen en geïsoleerd
- Visuele bevestiging welke bestanden geüpload zijn

### 3.3 AI Analyse Pipeline (multi-agent)
Minimaal 3 gespecialiseerde AI-agents die parallel draaien na upload:

**Agent 1 — NIS2 Compliance Scanner**
- Scant documenten op NIS2 Art. 21 maatregelen
- Output: per maatregel status (voldaan/deels/niet) + onderbouwing uit het document

**Agent 2 — IEC 62443 Compliance Scanner**
- Scant op IEC 62443-3-2 zones, conduits, SL-targets
- Output: per FR (FR1-FR7) status + gaps + aanbevelingen

**Agent 3 — Bestek & Requirements Analyst**
- Leest bestek/projecteisen
- Extraheert security-relevante vereisten
- Matcht die aan de normen
- Detecteert conflicten of ontbrekende eisen

**Agent 4 — Gap & Opportunity Detector**
- Combineert output van agents 1-3
- Genereert top-5 prioritaire gaps
- Genereert top-5 kansen/aanbevelingen voor extra werk
- Onderbouwt elke aanbeveling met referentie naar norm + document

### 3.4 SbDD Generator
- Op basis van analyse-output + wizard-invoer (bestaande 14-stappen wizard)
- Genereert compleet SbDD markdown document
- Download als PDF / Word-achtig formaat
- Opgeslagen per project

### 3.5 AI Chat Interface
- Ingebouwde chat per project
- Gebruiker kan vragen stellen, AI antwoordt op basis van projectdocumenten
- AI kan controlerende vragen stellen aan gebruiker (bidirectioneel)
- Volledige chathistorie opgeslagen per project
- AI heeft alleen toegang tot documenten van die specifieke sessie (strict isolatie)

### 3.6 Documentatiepagina
- Ingebakken /docs route met:
  - Hoe werkt het systeem (stappen uitgelegd)
  - Wat doet elke AI-agent
  - Welke normen worden gecontroleerd
  - FAQ
  - Versiehistorie

---

## 4. Niet-functionele eisen

### Security & Compliance (het systeem zelf moet ook compliant zijn)
- Sessie-isolatie: gebruiker X kan nooit data van gebruiker Y zien
- AI raadpleegt alleen documenten van de actieve sessie
- Uploads versleuteld opgeslagen
- HTTPS verplicht
- Input sanitization op alle uploads
- Geen loggen van documentinhoud buiten de sessie
- GDPR-compliance: data-retentiebeleid, recht op verwijdering
- Audit log: wie deed wat wanneer

### Prestaties
- Upload tot 50MB (ZIP)
- Analyse pipeline: feedback binnen 30 seconden (streaming preferred)
- Chat response: < 5 seconden

### Technische eisen
- Azure AD SSO integratie: architectuur klaarzetten, niet activeren in v1
- Responsive design (ook bruikbaar op tablet)
- Heijmans huisstijl: #003D7C (blauw), #F36F21 (oranje), clean corporate look

---

## 5. Huisstijl

Heijmans corporate:
- Primair: #003D7C (donkerblauw)
- Accent: #F36F21 (oranje)
- Achtergrond: #F5F5F5 (lichtgrijs)
- Tekst: #1A1A1A
- Font: Inter of system-ui
- Cards met subtiele shadow, rounded corners (xl)
- Geen playful UI — professioneel, vertrouwenwekkend, enterprise

---

## 6. Tech Stack voorstel (ter review door Architect)

| Component | Voorstel |
|-----------|---------|
| Frontend | Next.js 14 (App Router, TypeScript) |
| Styling | Tailwind CSS + shadcn/ui |
| Backend/API | Next.js API Routes + tRPC (optioneel) |
| Database | PostgreSQL via Prisma (of SQLite voor dev) |
| Auth | NextAuth.js (email/wachtwoord v1, Azure AD v2) |
| File storage | Lokaal filesystem per sessie (VPS) of S3-compatible |
| AI orchestration | Anthropic Claude API (Haiku voor analyse, Sonnet voor chat) |
| Document parsing | pdf-parse, mammoth (DOCX), xlsx (Excel) |
| Deployment | Docker-compose op NUC of Hetzner VPS |

Architect mag stack aanpassen. Doel: werkend, maintainable, uitbreidbaar.

---

## 7. Deliverables

1. Volledige technische specificatie (Architect output)
2. Werkende MVP applicatie
3. Docker-compose voor deployment
4. README.md met setup instructies
5. Ingebakken documentatiepagina (/docs)
6. Guardian security review rapport
7. Oracle ship-readiness approval

---

## 8. Pad naar online

Na Oracle approval: deployen op Hetzner VPS of NUC + HTTPS via nginx + Let's Encrypt.
Ricardo wil het kunnen bekijken via URL.

