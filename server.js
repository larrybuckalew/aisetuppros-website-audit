require('dotenv').config();
const express = require('express');
const axios = require('axios');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const PDFDocument = require('pdfkit');
const fs = require('fs');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static('public'));
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Store audits in memory (use Supabase in production)
const audits = new Map();

// ============================================
// MAIN ROUTES
// ============================================

// Landing page
app.get('/', (req, res) => {
    res.render('index');
});

// Start audit
app.post('/audit', async (req, res) => {
    const { url, email, name, company } = req.body;
    
    if (!url) {
        return res.status(400).json({ error: 'URL is required' });
    }

    const auditId = uuidv4();
    const cleanUrl = url.startsWith('http') ? url : `https://${url}`;
    
    // Initialize audit record
    audits.set(auditId, {
        id: auditId,
        url: cleanUrl,
        email,
        name,
        company,
        status: 'started',
        progress: [],
        results: null,
        createdAt: new Date()
    });

    // Start audit in background
    runAudit(auditId, cleanUrl, email, name, company);
    
    res.json({ 
        success: true, 
        auditId,
        message: 'Audit started! This takes about 60-90 seconds.',
        statusUrl: `/audit/${auditId}/status`
    });
});

// Check audit status
app.get('/audit/:id/status', (req, res) => {
    const audit = audits.get(req.params.id);
    if (!audit) {
        return res.status(404).json({ error: 'Audit not found' });
    }
    res.json({
        id: audit.id,
        status: audit.status,
        progress: audit.progress,
        results: audit.results
    });
});

// View audit results page
app.get('/audit/:id', (req, res) => {
    const audit = audits.get(req.params.id);
    if (!audit) {
        return res.status(404).render('error', { message: 'Audit not found' });
    }
    res.render('results', { audit });
});

// Download PDF report
app.get('/audit/:id/pdf', async (req, res) => {
    const audit = audits.get(req.params.id);
    if (!audit || !audit.results) {
        return res.status(404).json({ error: 'Audit not found or not complete' });
    }
    
    const pdfBuffer = await generatePDF(audit);
    
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${audit.url.replace(/https?:\/\//, '')}.pdf"`);
    res.send(pdfBuffer);
});

// ============================================
// AUDIT ENGINE
// ============================================

async function runAudit(auditId, url, email, name, company) {
    const audit = audits.get(auditId);
    
    try {
        // Step 1: Scrape website content
        addProgress(auditId, '🔍 Analyzing website content...');
        const siteData = await scrapeWebsite(url);
        
        // Step 2: Run PageSpeed analysis
        addProgress(auditId, '⚡ Checking page performance...');
        const pageSpeedData = await getPageSpeed(url);
        
        // Step 3: Get brand information
        addProgress(auditId, '🎨 Extracting brand information...');
        const brandData = await getBrandData(url);
        
        // Step 4: AI Analysis
        addProgress(auditId, '🤖 Running AI analysis...');
        const aiAnalysis = await analyzeWithAI(url, siteData, pageSpeedData, brandData);
        
        // Step 5: Generate scores
        addProgress(auditId, '📊 Calculating scores...');
        const scores = calculateScores(pageSpeedData, aiAnalysis);
        
        // Compile results
        audit.results = {
            url,
            timestamp: new Date().toISOString(),
            scores,
            performance: pageSpeedData,
            brand: brandData,
            content: {
                title: siteData.title,
                description: siteData.description,
                wordCount: siteData.wordCount,
                headings: siteData.headings,
                images: siteData.imageCount,
                links: siteData.linkCount
            },
            ai: aiAnalysis,
            recommendations: aiAnalysis.recommendations
        };
        
        audit.status = 'completed';
        addProgress(auditId, '✅ Audit complete!');
        
        // Send email if provided
        if (email) {
            addProgress(auditId, '📧 Sending report...');
            await sendReportEmail(email, name, audit);
        }
        
        // Capture lead in GHL
        if (email) {
            await captureLead(email, name, company, url, scores);
        }
        
    } catch (error) {
        console.error('Audit error:', error);
        audit.status = 'error';
        audit.error = error.message;
        addProgress(auditId, `❌ Error: ${error.message}`);
    }
}

function addProgress(auditId, message) {
    const audit = audits.get(auditId);
    if (audit) {
        audit.progress.push({
            message,
            timestamp: new Date().toISOString()
        });
    }
}

// ============================================
// INTEGRATION FUNCTIONS
// ============================================

// Firecrawl - Website Scraping
async function scrapeWebsite(url) {
    try {
        const response = await axios.post('https://api.firecrawl.dev/v0/scrape', {
            url,
            pageOptions: {
                onlyMainContent: true
            }
        }, {
            headers: {
                'Authorization': `Bearer ${process.env.FIRECRAWL_API_KEY}`,
                'Content-Type': 'application/json'
            }
        });
        
        const data = response.data?.data || {};
        const content = data.markdown || data.content || '';
        
        // Extract basic SEO info
        const title = data.metadata?.title || '';
        const description = data.metadata?.description || '';
        
        // Count elements
        const headings = (content.match(/^#{1,3}\s/gm) || []).length;
        const wordCount = content.split(/\s+/).filter(w => w.length > 0).length;
        const images = (content.match(/!\[/g) || []).length;
        const links = (content.match(/\[/g) || []).length;
        
        return {
            title,
            description,
            content: content.substring(0, 5000), // First 5000 chars
            wordCount,
            headings,
            imageCount: images,
            linkCount: links,
            raw: content
        };
    } catch (error) {
        console.error('Firecrawl error:', error.message);
        // Fallback: basic fetch
        return await basicScrape(url);
    }
}

// Fallback scraping
async function basicScrape(url) {
    try {
        const response = await axios.get(url, {
            headers: { 'User-Agent': 'AISetupPros-Audit/1.0' },
            timeout: 15000
        });
        
        const html = response.data;
        const title = html.match(/<title>(.*?)<\/title>/i)?.[1] || '';
        const description = html.match(/<meta name="description" content="(.*?)"/i)?.[1] || '';
        const wordCount = html.replace(/<[^>]+>/g, ' ').split(/\s+/).filter(w => w.length > 2).length;
        
        return {
            title,
            description,
            content: html.replace(/<[^>]+>/g, ' ').substring(0, 3000),
            wordCount,
            headings: (html.match(/<h[1-3]/g) || []).length,
            imageCount: (html.match(/<img/g) || []).length,
            linkCount: (html.match(/<a /g) || []).length
        };
    } catch (error) {
        return {
            title: 'Unable to fetch',
            description: '',
            content: '',
            wordCount: 0,
            headings: 0,
            imageCount: 0,
            linkCount: 0
        };
    }
}

// Google PageSpeed API
async function getPageSpeed(url) {
    try {
        const apiUrl = `https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=${encodeURIComponent(url)}&key=${process.env.PAGESPEED_API_KEY}&category=PERFORMANCE&category=ACCESSIBILITY&category=SEO&strategy=MOBILE`;
        
        const response = await axios.get(apiUrl, { timeout: 60000 });
        const data = response.data;
        
        const categories = data.lighthouseResult?.categories || {};
        const audits = data.lighthouseResult?.audits || {};
        
        // Extract key metrics
        const metrics = {
            fcp: audits['first-contentful-paint']?.displayValue || 'N/A',
            lcp: audits['largest-contentful-paint']?.displayValue || 'N/A',
            tbt: audits['total-blocking-time']?.displayValue || 'N/A',
            cls: audits['cumulative-layout-shift']?.displayValue || 'N/A',
            si: audits['speed-index']?.displayValue || 'N/A'
        };
        
        // Get opportunities
        const opportunities = [];
        const diagnostics = [];
        
        for (const [key, audit] of Object.entries(audits)) {
            if (audit.details?.type === 'opportunity' && audit.score < 0.9) {
                opportunities.push({
                    title: audit.title,
                    description: audit.description,
                    savings: audit.displayValue || ''
                });
            }
        }
        
        return {
            performance: Math.round((categories.performance?.score || 0) * 100),
            accessibility: Math.round((categories.accessibility?.score || 0) * 100),
            seo: Math.round((categories.seo?.score || 0) * 100),
            metrics,
            opportunities: opportunities.slice(0, 5),
            raw: data
        };
    } catch (error) {
        console.error('PageSpeed error:', error.message);
        return {
            performance: 0,
            accessibility: 0,
            seo: 0,
            metrics: { fcp: 'N/A', lcp: 'N/A', tbt: 'N/A', cls: 'N/A', si: 'N/A' },
            opportunities: [],
            error: error.message
        };
    }
}

// Brandfetch API
async function getBrandData(url) {
    try {
        const domain = new URL(url).hostname;
        const response = await axios.get(`https://api.brandfetch.io/v2/brands/${domain}`, {
            headers: {
                'Authorization': `Bearer ${process.env.BRANDFETCH_API_KEY}`
            },
            timeout: 15000
        });
        
        const data = response.data;
        
        return {
            name: data.name || '',
            logo: data.logos?.[0]?.image || data.icon || '',
            colors: data.colors?.map(c => ({ hex: c.hex, type: c.type })) || [],
            fonts: data.fonts?.map(f => f.name) || [],
            found: true
        };
    } catch (error) {
        return {
            name: '',
            logo: '',
            colors: [],
            fonts: [],
            found: false
        };
    }
}

// xAI (Grok) - AI Analysis
async function analyzeWithAI(url, siteData, pageSpeedData, brandData) {
    try {
        const prompt = `You are a website audit expert for AISetupPros, an AI automation agency. Analyze this website and provide a comprehensive audit.

Website: ${url}
Title: ${siteData.title}
Description: ${siteData.description}
Word Count: ${siteData.wordCount}
Headings: ${siteData.headings}
Images: ${siteData.imageCount}
Links: ${siteData.linkCount}

PageSpeed Scores:
- Performance: ${pageSpeedData.performance}/100
- Accessibility: ${pageSpeedData.accessibility}/100
- SEO: ${pageSpeedData.seo}/100

Core Web Vitals:
- FCP: ${pageSpeedData.metrics.fcp}
- LCP: ${pageSpeedData.metrics.lcp}
- TBT: ${pageSpeedData.metrics.tbt}
- CLS: ${pageSpeedData.metrics.cls}

Brand: ${brandData.found ? brandData.name : 'Not detected'}

Provide your analysis in JSON format:
{
  "overallScore": <number 0-100>,
  "summary": "<2-3 sentence overview>",
  "strengths": ["<strength 1>", "<strength 2>", "<strength 3>"],
  "weaknesses": ["<weakness 1>", "<weakness 2>", "<weakness 3>"],
  "seoIssues": ["<issue 1>", "<issue 2>"],
  "conversionIssues": ["<issue 1>", "<issue 2>"],
  "recommendations": [
    {"priority": "high", "title": "<title>", "description": "<description>", "impact": "<expected impact>"},
    {"priority": "medium", "title": "<title>", "description": "<description>", "impact": "<expected impact>"},
    {"priority": "low", "title": "<title>", "description": "<description>", "impact": "<expected impact>"}
  ],
  "competitorComparison": "<brief comparison to typical competitors>",
  "quickWins": ["<quick win 1>", "<quick win 2>"]
}

Respond ONLY with the JSON, no other text.`;

        const response = await axios.post('https://api.x.ai/v1/chat/completions', {
            model: 'grok-3-mini',
            messages: [
                { role: 'user', content: prompt }
            ],
            temperature: 0.3
        }, {
            headers: {
                'Authorization': `Bearer ${process.env.XAI_API_KEY}`,
                'Content-Type': 'application/json'
            },
            timeout: 45000
        });

        const content = response.data.choices[0].message.content;
        
        // Parse JSON from response
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            return JSON.parse(jsonMatch[0]);
        }
        
        throw new Error('Invalid AI response format');
    } catch (error) {
        console.error('AI analysis error:', error.message);
        // Return fallback analysis
        return generateFallbackAnalysis(url, siteData, pageSpeedData);
    }
}

// Fallback analysis if AI fails
function generateFallbackAnalysis(url, siteData, pageSpeedData) {
    const perfScore = pageSpeedData.performance;
    const seoScore = pageSpeedData.seo;
    const accScore = pageSpeedData.accessibility;
    const overall = Math.round((perfScore + seoScore + accScore) / 3);
    
    return {
        overallScore: overall,
        summary: `This website scores ${overall}/100 overall. Performance is at ${perfScore}/100 with SEO at ${seoScore}/100. There are several opportunities for improvement that could significantly impact user experience and search rankings.`,
        strengths: [
            siteData.title ? 'Has a page title' : 'Basic structure exists',
            siteData.description ? 'Has meta description' : 'Content is accessible',
            'Website is live and accessible'
        ],
        weaknesses: [
            perfScore < 50 ? 'Poor page load performance' : 'Performance could be improved',
            seoScore < 70 ? 'SEO optimization needed' : 'SEO has room for improvement',
            'Conversion optimization opportunities exist'
        ],
        seoIssues: [
            !siteData.description ? 'Missing meta description' : 'Review keyword optimization',
            'Check heading structure and hierarchy'
        ],
        conversionIssues: [
            'Review call-to-action placement',
            'Consider adding trust signals'
        ],
        recommendations: [
            {
                priority: 'high',
                title: 'Improve Page Speed',
                description: 'Optimize images, enable compression, and minimize JavaScript to improve load times.',
                impact: 'Can improve user retention by 20-30%'
            },
            {
                priority: 'medium',
                title: 'Enhance SEO',
                description: 'Optimize meta tags, improve heading structure, and add schema markup.',
                impact: 'Can improve search rankings significantly'
            },
            {
                priority: 'low',
                title: 'Add Analytics',
                description: 'Implement comprehensive tracking to measure user behavior.',
                impact: 'Enables data-driven improvements'
            }
        ],
        competitorComparison: 'Competitors in this space typically score 70-85 on performance. Improving to match industry standards would require addressing the key issues identified above.',
        quickWins: [
            'Compress images for faster loading',
            'Add alt text to all images'
        ]
    };
}

// Score calculation
function calculateScores(pageSpeedData, aiAnalysis) {
    const perf = pageSpeedData.performance || 0;
    const seo = pageSpeedData.seo || 0;
    const acc = pageSpeedData.accessibility || 0;
    const overall = aiAnalysis.overallScore || Math.round((perf + seo + acc) / 3);
    
    return {
        overall,
        performance: perf,
        seo,
        accessibility: acc,
        grade: overall >= 90 ? 'A' : overall >= 80 ? 'B' : overall >= 70 ? 'C' : overall >= 60 ? 'D' : 'F'
    };
}

// SendGrid Email
async function sendReportEmail(email, name, audit) {
    try {
        const results = audit.results;
        const scores = results.scores;
        
        await axios.post('https://api.sendgrid.com/v3/mail/send', {
            personalizations: [{
                to: [{ email, name: name || '' }],
                dynamic_template_data: {
                    name: name || 'there',
                    url: audit.url,
                    overallScore: scores.overall,
                    grade: scores.grade,
                    performance: scores.performance,
                    seo: scores.seo,
                    accessibility: scores.accessibility,
                    summary: results.ai.summary,
                    reportUrl: `${process.env.BASE_URL}/audit/${audit.id}`,
                    pdfUrl: `${process.env.BASE_URL}/audit/${audit.id}/pdf`
                }
            }],
            from: { email: process.env.SENDGRID_FROM_EMAIL, name: 'AISetupPros Website Audit' },
            subject: `Your Website Audit: ${audit.url} - Score: ${scores.overall}/100 (${scores.grade})`,
            content: [{
                type: 'text/html',
                value: generateEmailHTML(audit)
            }]
        }, {
            headers: {
                'Authorization': `Bearer ${process.env.SENDGRID_API_KEY}`,
                'Content-Type': 'application/json'
            }
        });
    } catch (error) {
        console.error('Email error:', error.message);
    }
}

function generateEmailHTML(audit) {
    const r = audit.results;
    const s = r.scores;
    
    return `
    <!DOCTYPE html>
    <html>
    <head>
        <style>
            body { font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }
            .score-box { display: inline-block; background: white; padding: 15px 25px; border-radius: 8px; margin: 5px; text-align: center; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
            .score-value { font-size: 32px; font-weight: bold; }
            .score-label { font-size: 12px; color: #666; text-transform: uppercase; }
            .grade { font-size: 48px; font-weight: bold; color: ${s.overall >= 70 ? '#22c55e' : '#ef4444'}; }
            .btn { display: inline-block; background: #667eea; color: white; padding: 15px 30px; text-decoration: none; border-radius: 5px; margin-top: 20px; }
            .summary { background: white; padding: 20px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #667eea; }
        </style>
    </head>
    <body>
        <div class="header">
            <h1>🔍 Website Audit Complete</h1>
            <p>${audit.url}</p>
        </div>
        <div class="content">
            <div style="text-align: center; margin-bottom: 20px;">
                <div class="score-box">
                    <div class="score-value">${s.overall}</div>
                    <div class="score-label">Overall</div>
                </div>
                <div class="score-box">
                    <div class="grade">${s.grade}</div>
                    <div class="score-label">Grade</div>
                </div>
            </div>
            
            <div style="text-align: center;">
                <div class="score-box">
                    <div class="score-value">${s.performance}</div>
                    <div class="score-label">Performance</div>
                </div>
                <div class="score-box">
                    <div class="score-value">${s.seo}</div>
                    <div class="score-label">SEO</div>
                </div>
                <div class="score-box">
                    <div class="score-value">${s.accessibility}</div>
                    <div class="score-label">Accessibility</div>
                </div>
            </div>
            
            <div class="summary">
                <h3>📊 Summary</h3>
                <p>${r.ai.summary}</p>
            </div>
            
            <h3>🎯 Top Recommendations</h3>
            ${r.ai.recommendations.slice(0, 3).map(rec => `
                <div style="background: white; padding: 15px; border-radius: 8px; margin: 10px 0;">
                    <strong>${rec.priority === 'high' ? '🔴' : rec.priority === 'medium' ? '🟡' : '🟢'} ${rec.title}</strong>
                    <p style="color: #666; margin: 5px 0;">${rec.description}</p>
                </div>
            `).join('')}
            
            <div style="text-align: center; margin-top: 30px;">
                <a href="${process.env.BASE_URL}/audit/${audit.id}" class="btn">View Full Report</a>
                <a href="${process.env.BASE_URL}/audit/${audit.id}/pdf" class="btn" style="background: #22c55e;">Download PDF</a>
            </div>
            
            <p style="text-align: center; color: #666; margin-top: 30px; font-size: 12px;">
                Powered by <strong>AISetupPros</strong> - AI Automation for Business Growth<br>
                <a href="https://aisetuppros.com">aisetuppros.com</a>
            </p>
        </div>
    </body>
    </html>`;
}

// GoHighLevel - Lead Capture
async function captureLead(email, name, company, url, scores) {
    try {
        await axios.post('https://rest.gohighlevel.com/v1/contacts/', {
            email,
            firstName: name || '',
            companyName: company || '',
            source: 'Website Audit Tool',
            tags: ['website-audit', 'lead'],
            customFields: {
                auditedUrl: url,
                auditScore: scores.overall,
                auditGrade: scores.grade,
                performanceScore: scores.performance,
                seoScore: scores.seo
            }
        }, {
            headers: {
                'Authorization': `Bearer ${process.env.GHL_API_KEY}`,
                'Content-Type': 'application/json'
            }
        });
    } catch (error) {
        console.error('GHL lead capture error:', error.message);
    }
}

// PDF Generation
async function generatePDF(audit) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ margin: 50 });
        const buffers = [];
        
        doc.on('data', buffers.push.bind(buffers));
        doc.on('end', () => resolve(Buffer.concat(buffers)));
        
        const r = audit.results;
        const s = r.scores;
        
        // Header
        doc.fontSize(24).text('Website Audit Report', { align: 'center' });
        doc.moveDown();
        doc.fontSize(12).text(`AISetupPros | ${new Date().toLocaleDateString()}`, { align: 'center' });
        doc.moveDown(2);
        
        // URL
        doc.fontSize(14).text(`Website: ${audit.url}`);
        doc.moveDown();
        
        // Scores
        doc.fontSize(18).text(`Overall Score: ${s.overall}/100 (Grade: ${s.grade})`);
        doc.moveDown();
        
        doc.fontSize(12);
        doc.text(`Performance: ${s.performance}/100`);
        doc.text(`SEO: ${s.seo}/100`);
        doc.text(`Accessibility: ${s.accessibility}/100`);
        doc.moveDown(2);
        
        // Summary
        doc.fontSize(14).text('Summary', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(11).text(r.ai.summary);
        doc.moveDown(2);
        
        // Strengths
        doc.fontSize(14).text('Strengths', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(11);
        r.ai.strengths.forEach(s => doc.text(`✓ ${s}`));
        doc.moveDown(2);
        
        // Weaknesses
        doc.fontSize(14).text('Areas for Improvement', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(11);
        r.ai.weaknesses.forEach(w => doc.text(`✗ ${w}`));
        doc.moveDown(2);
        
        // Recommendations
        doc.fontSize(14).text('Recommendations', { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(11);
        r.ai.recommendations.forEach(rec => {
            const icon = rec.priority === 'high' ? '[HIGH]' : rec.priority === 'medium' ? '[MED]' : '[LOW]';
            doc.text(`${icon} ${rec.title}`);
            doc.fontSize(10).text(`   ${rec.description}`);
            doc.text(`   Impact: ${rec.impact}`);
            doc.fontSize(11);
            doc.moveDown(0.5);
        });
        
        // Footer
        doc.moveDown(2);
        doc.fontSize(10).text('Generated by AISetupPros AI Website Audit Tool', { align: 'center' });
        doc.text('www.aisetuppros.com', { align: 'center' });
        
        doc.end();
    });
}

// ============================================
// START SERVER
// ============================================

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`\n🚀 AISetupPros Website Audit Tool running at http://localhost:${PORT}\n`);
});
