'use client';

import { useState, useEffect } from 'react';

interface Heading {
    id: string;
    text: string;
    level: number;
}

interface Author {
    name: string;
    id: string;
    referenceInfo: {
        title: string;
        journal: string;
        year: string;
        refId: string;
    }[];
}

interface Reference {
    id: string;
    authors: string[];
    fullText: string;
    title: string;
    journal: string;
    year: string;
}

interface ParsedContent {
    html: string;
    headings: Heading[];
    references: Reference[];
    authors: Author[];
}

export default function WordParser() {
    const [parsedContent, setParsedContent] = useState<ParsedContent | null>(null);
    const [loading, setLoading] = useState(false);

    const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;

        setLoading(true);
        try {
            const mammoth = await import('mammoth');
            const arrayBuffer = await file.arrayBuffer();

            const result = await mammoth.convertToHtml({
                arrayBuffer
            });

            const content = analyzeContent(result.value);
            setParsedContent(content);

        } catch (error) {
            console.error('Error parsing Word document:', error);
        } finally {
            setLoading(false);
        }
    };

    const analyzeContent = (html: string): ParsedContent => {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, 'text/html');

        // Extract headings (same as before)
        const headingElements = doc.querySelectorAll('h1, h2, h3');
        const headings = Array.from(headingElements)
            .map((heading, index) => {
                const rawText = heading.textContent || '';
                const text = rawText
                    .replace(/^\d+\.?\s*/, '')
                    .replace(/\s+/g, ' ')
                    .trim();

                if (text.length > 80) return null;

                const id = text.toLowerCase()
                    .replace(/[^a-z0-9\s]/g, '')
                    .replace(/\s+/g, '-')
                    .replace(/(^-|-$)/g, '') || `heading-${index}`;

                heading.id = id;
                return { id, text, level: parseInt(heading.tagName.charAt(1)) };
            })
            .filter((heading): heading is Heading => {
                if (!heading) return false;
                const text = heading.text.toLowerCase();
                return heading.text.length > 1 &&
                    heading.text.length < 80 &&
                    !text.includes('table of contents') &&
                    !text.includes('list of figures');
            });

        // Add References if not found
        const allElements = doc.querySelectorAll('*');
        Array.from(allElements).forEach(el => {
            const text = el.textContent?.trim() || '';
            if (text.toLowerCase() === 'references' ||
                text.toLowerCase() === 'bibliography') {
                if (el.tagName.match(/^H[1-6]$/) ||
                    (el.tagName === 'P' && text.length < 20)) {
                    const exists = headings.some(h => h.text.toLowerCase().includes('reference'));
                    if (!exists) {
                        const refId = 'references';
                        el.id = refId;
                        headings.push({ id: refId, text: text, level: 2 });
                    }
                }
            }
        });

        // Extract references with detailed parsing
        const references = extractDetailedReferences(doc);

        // Create author index
        const authors = createAuthorIndex(references);

        // Process HTML with author links and tooltips
        const processedHtml = createInteractiveAuthorLinks(doc.body.innerHTML, references, authors);

        return { html: processedHtml, headings, references, authors };
    };

    const extractDetailedReferences = (doc: Document): Reference[] => {
        const references: Reference[] = [];
        const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6');

        let referencesSection = null;
        for (const heading of headings) {
            if (heading.textContent?.toLowerCase().includes('reference')) {
                referencesSection = heading;
                break;
            }
        }

        if (!referencesSection) return references;

        let referencesText = '';
        let currentElement = referencesSection.nextElementSibling;

        while (currentElement && !currentElement.matches('h1, h2, h3, h4, h5, h6')) {
            if (currentElement.textContent?.trim()) {
                referencesText += currentElement.textContent + '\n';
            }
            currentElement = currentElement.nextElementSibling;
        }

        // Parse structured references with more detail
        const referenceBlocks = referencesText.split(/\n\s*\d+\.\s*/).filter(block => block.trim());

        referenceBlocks.forEach((block, index) => {
            if (block.trim()) {
                const refNumber = index + 1;
                const refId = `ref-${refNumber}`;
                const parsedRef = parseReferenceDetails(block.trim());

                references.push({
                    id: refId,
                    authors: parsedRef.authors,
                    fullText: formatStructuredReference(block.trim(), refNumber),
                    title: parsedRef.title,
                    journal: parsedRef.journal,
                    year: parsedRef.year
                });
            }
        });

        return references;
    };

    const parseReferenceDetails = (text: string) => {
        const lines = text.split('\n').map(line => line.trim()).filter(line => line);

        // Extract authors from first line
        const authorsLine = lines[0] || '';
        const authors = authorsLine
            .split('∙')
            .map(author => author.trim())
            .filter(author => author.length > 0)
            .map(author => {
                // Clean author name and extract last name
                const cleaned = author.replace(/^\d+\.?\s*/, '').trim();
                const parts = cleaned.split(',');
                return parts[0]?.trim() || cleaned;
            });

        // Extract title from second line
        const title = lines[1] || 'Unknown Title';

        // Extract journal and year from third line
        const journalLine = lines[2] || '';
        const yearMatch = journalLine.match(/(\d{4})/);
        const year = yearMatch ? yearMatch[1] : 'Unknown Year';

        // Extract journal name (before year)
        const journal = journalLine
            .replace(/\d{4}.*$/, '')
            .replace(/[;,]\s*$/, '')
            .trim() || 'Unknown Journal';

        return { authors, title, journal, year };
    };

    const createAuthorIndex = (references: Reference[]): Author[] => {
        const authorMap = new Map<string, Author>();

        references.forEach(ref => {
            ref.authors.forEach(authorName => {
                if (authorName && authorName.length > 2) {
                    const authorId = authorName.toLowerCase().replace(/[^a-z0-9]/g, '-');

                    if (!authorMap.has(authorId)) {
                        authorMap.set(authorId, {
                            name: authorName,
                            id: authorId,
                            referenceInfo: []
                        });
                    }

                    const author = authorMap.get(authorId)!;
                    author.referenceInfo.push({
                        title: ref.title,
                        journal: ref.journal,
                        year: ref.year,
                        refId: ref.id
                    });
                }
            });
        });

        return Array.from(authorMap.values());
    };

    const createInteractiveAuthorLinks = (html: string, references: Reference[], authors: Author[]): string => {
        let processedHtml = html;

        // First, add author-specific anchors to existing references without removing the list structure
        const parser = new DOMParser();
        const doc = parser.parseFromString(processedHtml, 'text/html');
        const headings = doc.querySelectorAll('h1, h2, h3, h4, h5, h6');

        let referencesHeading = null;
        for (const heading of headings) {
            if (heading.textContent?.toLowerCase().includes('reference')) {
                referencesHeading = heading;
                break;
            }
        }

        if (referencesHeading) {
            // Find the references section content (could be a list, paragraphs, etc.)
            let currentElement = referencesHeading.nextElementSibling;
            let refIndex = 0;

            while (currentElement && !currentElement.matches('h1, h2, h3, h4, h5, h6')) {
                // Handle list items (ol, ul > li)
                if (currentElement.tagName === 'OL' || currentElement.tagName === 'UL') {
                    const listItems = currentElement.querySelectorAll('li');
                    listItems.forEach((li, index) => {
                        const refId = `ref-${refIndex + index + 1}`;
                        li.id = refId;
                        li.className = (li.className || '') + ' reference-item';
                        
                        // Add author anchors for this reference
                        if (references[refIndex + index]) {
                            references[refIndex + index].authors.forEach(authorName => {
                                const authorId = authorName.toLowerCase().replace(/[^a-z0-9]/g, '-');
                                const authorAnchor = doc.createElement('span');
                                authorAnchor.id = `author-${authorId}-ref-${refIndex + index + 1}`;
                                authorAnchor.className = 'author-anchor';
                                li.insertBefore(authorAnchor, li.firstChild);
                            });
                        }
                    });
                    refIndex += listItems.length;
                }
                // Handle paragraph-based references
                else if (currentElement.tagName === 'P' && currentElement.textContent?.trim()) {
                    const refId = `ref-${refIndex + 1}`;
                    currentElement.id = refId;
                    currentElement.className = (currentElement.className || '') + ' reference-item';
                    
                    // Add author anchors for this reference
                    if (references[refIndex]) {
                        references[refIndex].authors.forEach(authorName => {
                            const authorId = authorName.toLowerCase().replace(/[^a-z0-9]/g, '-');
                            const authorAnchor = doc.createElement('span');
                            authorAnchor.id = `author-${authorId}-ref-${refIndex + 1}`;
                            authorAnchor.className = 'author-anchor';
                            if (currentElement) {
                                currentElement.insertBefore(authorAnchor, currentElement.firstChild);
                            }
                        });
                    }
                    refIndex++;
                }

                currentElement = currentElement.nextElementSibling;
            }

            processedHtml = doc.body.innerHTML;
        }

        // Create interactive author links that scroll to references
        authors.forEach(author => {
            if (author.name && author.name.length > 2) {
                const regex = new RegExp(`\\b${author.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');

                processedHtml = processedHtml.replace(regex, (match) => {
                    return `<span class="author-link interactive-author" 
                    data-author-id="${author.id}"
                    data-scroll-target="author-${author.id}-ref"
                    title="Click to view ${author.name}'s publications in references"
                    style="color: #3b82f6; cursor: pointer; text-decoration: underline; text-decoration-style: dotted; padding: 1px 2px; border-radius: 2px; transition: all 0.2s ease;">${match}</span>`;
                });
            }
        });

        return processedHtml;
    };

    // Rest of the helper functions remain the same
    const formatStructuredReference = (text: string, refNumber: number): string => {
        const lines = text.split('\n').map(line => line.trim()).filter(line => line);

        if (lines.length === 0) return text;

        let html = `<div class="reference-entry">`;
        html += `<div class="ref-number">${refNumber}.</div>`;

        if (lines[0]) {
            const authorsLine = lines[0].replace(/∙/g, ' <span class="author-separator">∙</span> ');
            html += `<div class="ref-authors">${authorsLine}</div>`;
        }

        if (lines[1]) {
            html += `<div class="ref-title">${lines[1]}</div>`;
        }

        if (lines[2]) {
            html += `<div class="ref-journal">${lines[2]}</div>`;
        }

        for (let i = 3; i < lines.length; i++) {
            const line = lines[i];
            if (line.match(/^(Crossref|Scopus|PubMed|Google Scholar|Full Text)/)) {
                html += `<div class="ref-link">${line}</div>`;
            } else {
                html += `<div class="ref-extra">${line}</div>`;
            }
        }

        html += `</div>`;
        return html;
    };

    if (parsedContent) {
        return <DocumentViewer content={parsedContent} onBack={() => setParsedContent(null)} />;
    }

    // Upload UI remains the same
    return (
        <div className="min-h-screen bg-gradient-to-br from-blue-50 via-white to-indigo-50">
            <div className="max-w-4xl mx-auto p-8">
                <div className="text-center mb-12">
                    <div className="mb-6">
                        <div className="inline-flex items-center justify-center w-16 h-16 bg-blue-600 rounded-full mb-4">
                            <svg className="w-8 h-8 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                            </svg>
                        </div>
                        <h1 className="text-5xl font-bold text-gray-800 mb-4">Word to Web</h1>
                        <p className="text-xl text-gray-600 max-w-2xl mx-auto leading-relaxed">
                            Transform your Word documents into beautiful, interactive web pages with automatic table of contents and smart navigation
                        </p>
                    </div>
                </div>

                <div className="bg-white rounded-2xl shadow-xl p-8 border border-gray-100">
                    <div className="text-center mb-8">
                        <h2 className="text-2xl font-semibold text-gray-800 mb-2">Upload Your Document</h2>
                        <p className="text-gray-500">Support for .docx files with automatic reference linking</p>
                    </div>

                    <div className="border-2 border-dashed border-blue-300 rounded-xl p-12 text-center bg-blue-50/30 hover:bg-blue-50/50 transition-colors">
                        <div className="mb-4">
                            <svg className="w-12 h-12 text-blue-500 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
                            </svg>
                        </div>
                        <input
                            type="file"
                            accept=".docx"
                            onChange={handleFileUpload}
                            className="block w-full text-sm text-gray-600 file:mr-4 file:py-4 file:px-8 file:rounded-full file:border-0 file:text-sm file:font-medium file:bg-gradient-to-r file:from-blue-500 file:to-blue-600 file:text-white hover:file:from-blue-600 hover:file:to-blue-700 file:cursor-pointer cursor-pointer file:shadow-md"
                        />
                        {loading && (
                            <div className="mt-6 flex items-center justify-center">
                                <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-blue-600 mr-3"></div>
                                <span className="text-blue-600 font-medium">Converting document...</span>
                            </div>
                        )}
                    </div>

                    <div className="mt-8 text-center">
                        <p className="text-sm text-gray-500">
                            Your document will be processed locally in your browser. No data is sent to external servers.
                        </p>
                    </div>
                </div>
            </div>
        </div>
    );
}

function DocumentViewer({ content, onBack }: { content: ParsedContent; onBack: () => void }) {
    const [activeHeading, setActiveHeading] = useState<string>('');
    const [showAllHeadings, setShowAllHeadings] = useState(true);

    const scrollToElement = (id: string) => {
        const element = document.getElementById(id);
        if (element) {
            element.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setActiveHeading(id);
        }
    };

    const highlightElement = (element: HTMLElement) => {
        // Add highlight effect
        element.style.backgroundColor = '#fef3c7';
        element.style.border = '2px solid #f59e0b';
        element.style.borderRadius = '8px';
        element.style.transition = 'all 0.3s ease';
        
        // Remove highlight after 3 seconds
        setTimeout(() => {
            element.style.backgroundColor = '';
            element.style.border = '';
            element.style.borderRadius = '';
        }, 3000);
    };

    const highlightAuthorReferences = (authorId: string | null) => {
        if (!authorId) return;
        
        // Find all references by this author using the new anchor format
        const author = content.authors.find(a => a.id === authorId);
        if (author) {
            // Look for both old and new anchor formats
            author.referenceInfo.forEach((refInfo, index) => {
                // Try the reference ID first
                let refElement = document.getElementById(refInfo.refId);
                
                // If not found, try to find by author anchor
                if (!refElement) {
                    const authorAnchor = document.getElementById(`author-${authorId}-ref-${index + 1}`);
                    if (authorAnchor) {
                        refElement = authorAnchor.closest('.reference-item') as HTMLElement;
                    }
                }
                
                if (refElement) {
                    highlightElement(refElement);
                }
            });
        }
    };

    // Handle author link interactions
    useEffect(() => {
        const handleAuthorClick = (event: Event) => {
            const target = event.target as HTMLElement;
            if (target.classList.contains('interactive-author')) {
                event.preventDefault();

                const scrollTarget = target.getAttribute('data-scroll-target');
                const authorId = target.getAttribute('data-author-id');
                
                if (scrollTarget) {
                    // First scroll to references section
                    const referencesElement = document.getElementById('references');
                    if (referencesElement) {
                        referencesElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        
                        // Then highlight author-specific references
                        setTimeout(() => {
                            highlightAuthorReferences(authorId);
                        }, 500);
                    }
                } else {
                    // Fallback: scroll to first reference by this author
                    const firstRef = content.authors.find(a => a.id === authorId)?.referenceInfo[0];
                    if (firstRef) {
                        const refElement = document.getElementById(firstRef.refId);
                        if (refElement) {
                            refElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            highlightElement(refElement);
                        }
                    }
                }
            }
        };

        document.addEventListener('click', handleAuthorClick);

        return () => {
            document.removeEventListener('click', handleAuthorClick);
        };
    }, []);

    // Scroll-based active section detection (same as before)
    useEffect(() => {
        const handleScroll = () => {
            const headingElements = content.headings.map(heading =>
                document.getElementById(heading.id)
            ).filter(Boolean);

            let currentActive = '';
            const scrollPosition = window.scrollY + 150;

            for (let i = headingElements.length - 1; i >= 0; i--) {
                const element = headingElements[i];
                if (element && element.offsetTop <= scrollPosition) {
                    currentActive = element.id;
                    break;
                }
            }

            setActiveHeading(currentActive);
        };

        window.addEventListener('scroll', handleScroll, { passive: true });
        handleScroll();

        return () => window.removeEventListener('scroll', handleScroll);
    }, [content.headings]);

    const visibleHeadings = content.headings;

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50">
            {/* Header with Back Button */}
            <div className="sticky top-0 z-40 bg-white/80 backdrop-blur-md border-b border-gray-200">
                <div className="max-w-7xl mx-auto px-6 py-4">
                    <div className="flex items-center justify-between">
                        <button
                            onClick={onBack}
                            className="inline-flex items-center px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-lg transition-colors font-medium"
                        >
                            <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                            </svg>
                            Back to Upload
                        </button>
                        <div className="text-sm text-gray-500">
                            {content.headings.length} sections • {content.references.length} references • {content.authors.length} authors
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex max-w-7xl mx-auto">
                {/* Sidebar - same as before */}
                <aside className="w-64 min-h-screen bg-white/95 backdrop-blur-sm border-r border-gray-100">
                    <div className="sticky top-20 p-4">
                        <div className="mb-4">
                            <button className="text-xs text-gray-400 hover:text-gray-600 font-medium uppercase tracking-wider transition-colors">
                                Hide Outline
                            </button>
                        </div>

                        <nav className="overflow-y-auto" style={{ maxHeight: 'calc(100vh - 200px)' }}>
                            <ul className="space-y-0.5">
                                {content.headings.length === 0 ? (
                                    <li className="text-xs text-gray-400 py-2 px-2">No headings found</li>
                                ) : (
                                    visibleHeadings.map((heading) => (
                                        <li key={heading.id}>
                                            <button
                                                onClick={() => scrollToElement(heading.id)}
                                                className={`text-left w-full px-2 py-1.5 text-xs transition-all duration-200 rounded font-medium ${activeHeading === heading.id
                                                        ? 'text-blue-700 bg-blue-50/80'
                                                        : 'text-gray-600 hover:text-gray-900 hover:bg-gray-50/50'
                                                    }`}
                                                title={heading.text}
                                            >
                                                <span className="block truncate leading-tight">{heading.text}</span>
                                            </button>
                                        </li>
                                    ))
                                )}
                            </ul>
                        </nav>
                    </div>
                </aside>

                {/* Main Content Area */}
                <main className="flex-1 min-h-screen">
                    <div className="max-w-4xl mx-auto p-8">
                        <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
                            <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-8 py-6">
                                <div className="text-white">
                                    <h1 className="text-2xl font-bold mb-2">Research Document</h1>
                                    <p className="text-blue-100">Interactive web version with smart navigation and clickable author references</p>
                                </div>
                            </div>

                            <div className="px-8 py-8">
                                <div
                                    className="prose prose-lg max-w-none article-content"
                                    dangerouslySetInnerHTML={{ __html: content.html }}
                                />
                            </div>
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}