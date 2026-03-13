# 🚀 AISetupPros - AI Website Audit Tool

An AI-powered website audit tool that generates comprehensive performance, SEO, and conversion optimization reports.

## Features

- ⚡ **Performance Analysis** — Google PageSpeed Insights integration
- 🎨 **Brand Detection** — Automatic brand extraction via Brandfetch
- 🤖 **AI-Powered Analysis** — xAI (Grok) generates smart recommendations
- 🔍 **Web Scraping** — Firecrawl for content analysis
- 📧 **Email Reports** — SendGrid delivers beautiful HTML reports
- 📋 **Lead Capture** — GoHighLevel integration for new leads
- 📄 **PDF Export** — Download professional PDF reports

## Tech Stack

| Component | Service |
|-----------|---------|
| AI Analysis | xAI (Grok 3 Mini) |
| Performance | Google PageSpeed API |
| Scraping | Firecrawl |
| Branding | Brandfetch |
| Email | SendGrid |
| Lead Capture | GoHighLevel |
| Database | Supabase |
| Backend | Node.js + Express |
| Frontend | EJS Templates |

## Quick Start

```bash
# Install dependencies
npm install

# Start the server
npm start

# Open browser
open http://localhost:3000
```

## Environment Variables

Copy `.env.example` to `.env` and configure:

- `PORT` — Server port (default: 3000)
- `XAI_API_KEY` — xAI API key for AI analysis
- `PAGESPEED_API_KEY` — Google PageSpeed API key
- `BRANDFETCH_API_KEY` — Brandfetch API key
- `FIRECRAWL_API_KEY` — Firecrawl API key
- `SENDGRID_API_KEY` — SendGrid API key
- `GHL_API_KEY` — GoHighLevel API key
- `SUPABASE_URL` — Supabase project URL
- `SUPABASE_ANON_KEY` — Supabase anonymous key

## API Endpoints

### Start Audit
```
POST /audit
{
  "url": "https://example.com",
  "email": "user@example.com",
  "name": "John Smith",
  "company": "Acme Inc"
}
```

### Check Status
```
GET /audit/:id/status
```

### View Results
```
GET /audit/:id
```

### Download PDF
```
GET /audit/:id/pdf
```

## Audit Flow

1. **Scrape** — Firecrawl extracts website content
2. **Performance** — Google PageSpeed analyzes speed metrics
3. **Branding** — Brandfetch detects brand assets
4. **AI Analysis** — Grok analyzes all data and generates recommendations
5. **Report** — Beautiful results page + PDF + email delivery
6. **Lead Capture** — Contact sent to GoHighLevel CRM

## Deployment

### DigitalOcean
```bash
doctl apps create --spec app-spec.yaml
```

### Render
Connect GitHub repo and deploy automatically.

### Netlify
```bash
netlify deploy --prod
```

## Next Steps

- [ ] Add user authentication
- [ ] Historical audit tracking
- [ ] Competitor comparison
- [ ] White-label reports for agencies
- [ ] API rate limiting
- [ ] Webhook integrations

---

**Built by [AISetupPros](https://aisetuppros.com) — AI Automation for Business Growth**
