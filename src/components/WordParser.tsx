'use client';

import { useState, useEffect } from 'react';

interface Heading {
  id: string;
  text: string;
  level: number;
}

interface Reference {
  id: string;
  authors: string[];
  fullText: string;
}

interface ParsedContent {
  html: string;
  headings: Heading[];
  references: Reference[];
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
    
    // Extract only actual headings (H1, H2, H3)
    const headingElements = doc.querySelectorAll('h1, h2, h3');
    console.log('Found heading elements:', headingElements.length);
    
    const headings = Array.from(headingElements)
      .map((heading, index) => {
        const rawText = heading.textContent || '';
        console.log(`Heading ${index}:`, rawText);
        
        // Clean the text: remove numbers, extra spaces, keep it short
        const text = rawText
          .replace(/^\d+\.?\s*/, '') // Remove leading numbers like "1. "
          .replace(/\s+/g, ' ')      // Normalize spaces
          .trim();
        
        console.log(`Cleaned text:`, text);
        
        // Skip if it's too long (likely a paragraph, not a heading)
        if (text.length > 80) {
          console.log('Skipped - too long');
          return null;
        }
        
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
        const isValid = heading.text.length > 1 && 
               heading.text.length < 80 && // Not too long
               !text.includes('table of contents') &&
               !text.includes('list of figures') &&
               !text.match(/^fig\s+\d+/) &&
               !text.match(/^table\s+\d+/);
        
        console.log(`Heading "${heading.text}" - Valid: ${isValid}`);
        return isValid;
      });

    console.log('Final headings:', headings.map(h => h.text));

    // Ensure References section is included if it exists
    const allElements = doc.querySelectorAll('*');
    let referencesFound = false;
    
    Array.from(allElements).forEach(el => {
      const text = el.textContent?.trim() || '';
      if (text.toLowerCase() === 'references' || 
          text.toLowerCase() === 'bibliography' ||
          text.toLowerCase() === 'works cited') {
        
        // Check if it's likely a heading (not inside a paragraph)
        if (el.tagName.match(/^H[1-6]$/) || 
            (el.tagName === 'P' && text.length < 20)) {
          
          console.log('Found References section:', text);
          
          // Add to headings if not already there
          const exists = headings.some(h => h.text.toLowerCase().includes('reference'));
          if (!exists) {
            const refId = 'references';
            el.id = refId;
            headings.push({
              id: refId,
              text: text,
              level: 2
            });
            referencesFound = true;
            console.log('Added References to headings');
          }
        }
      }
    });

    console.log('References found:', referencesFound);

    // Extract references
    const references = extractReferences(doc);
    
    // Process author links
    const processedHtml = createAuthorLinks(doc.body.innerHTML, references);

    return { html: processedHtml, headings, references };
  };

  const extractReferences = (doc: Document): Reference[] => {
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
    
    // Get all content after references heading as text
    let referencesText = '';
    let currentElement = referencesSection.nextElementSibling;
    
    while (currentElement && !currentElement.matches('h1, h2, h3, h4, h5, h6')) {
      if (currentElement.textContent?.trim()) {
        referencesText += currentElement.textContent + '\n';
      }
      currentElement = currentElement.nextElementSibling;
    }
    
    // Parse structured references
    const referenceBlocks = referencesText.split(/\n\s*\d+\.\s*/).filter(block => block.trim());
    
    referenceBlocks.forEach((block, index) => {
      if (block.trim()) {
        const refNumber = index + 1;
        const refId = `ref-${refNumber}`;
        const formattedRef = formatStructuredReference(block.trim(), refNumber);
        const authors = extractAuthorsFromStructuredRef(block);
        
        references.push({ 
          id: refId, 
          authors, 
          fullText: formattedRef 
        });
      }
    });
    
    return references;
  };

  const formatStructuredReference = (text: string, refNumber: number): string => {
    const lines = text.split('\n').map(line => line.trim()).filter(line => line);
    
    if (lines.length === 0) return text;
    
    let html = `<div class="reference-entry">`;
    html += `<div class="ref-number">${refNumber}.</div>`;
    
    // First line is usually authors
    if (lines[0]) {
      const authorsLine = lines[0].replace(/∙/g, ' <span class="author-separator">∙</span> ');
      html += `<div class="ref-authors">${authorsLine}</div>`;
    }
    
    // Second line is usually title
    if (lines[1]) {
      html += `<div class="ref-title">${lines[1]}</div>`;
    }
    
    // Third line is usually journal info
    if (lines[2]) {
      html += `<div class="ref-journal">${lines[2]}</div>`;
    }
    
    // Additional lines (database links, etc.)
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

  const extractAuthorsFromStructuredRef = (text: string): string[] => {
    const lines = text.split('\n');
    if (lines.length === 0) return [];
    
    const authorsLine = lines[0];
    // Split by bullet points (∙) and extract author names
    const authors = authorsLine
      .split('∙')
      .map(author => author.trim())
      .filter(author => author.length > 0)
      .map(author => {
        // Extract just the last name for linking
        const parts = author.split(',');
        return parts[0]?.trim() || author.trim();
      });
    
    return authors;
  };

  const createAuthorLinks = (html: string, references: Reference[]): string => {
    let processedHtml = html;
    
    // First, inject the structured references HTML into the references section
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
      // Remove existing reference content
      let nextElement = referencesHeading.nextElementSibling;
      const toRemove: Element[] = [];
      
      while (nextElement && !nextElement.matches('h1, h2, h3, h4, h5, h6')) {
        toRemove.push(nextElement);
        nextElement = nextElement.nextElementSibling;
      }
      
      toRemove.forEach(el => el.remove());
      
      // Add structured references
      references.forEach(ref => {
        const refDiv = doc.createElement('div');
        refDiv.id = ref.id;
        refDiv.className = 'reference-item';
        refDiv.innerHTML = ref.fullText;
        referencesHeading.insertAdjacentElement('afterend', refDiv);
      });
      
      processedHtml = doc.body.innerHTML;
    }
    
    // Then create author links throughout the document
    references.forEach(ref => {
      ref.authors.forEach(author => {
        if (author && author.length > 2) {
          const regex = new RegExp(`\\b${author.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
          processedHtml = processedHtml.replace(regex, (match) => {
            return `<a href="#${ref.id}" class="author-link" title="Go to reference">${match}</a>`;
          });
        }
      });
    });
    
    return processedHtml;
  };

  if (parsedContent) {
    return <DocumentViewer content={parsedContent} onBack={() => setParsedContent(null)} />;
  }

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
  const [showAllHeadings, setShowAllHeadings] = useState(false);

  const scrollToElement = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setActiveHeading(id); // Set active when clicked
    }
  };

  // Scroll-based active section detection
  useEffect(() => {
    const handleScroll = () => {
      const headingElements = content.headings.map(heading => 
        document.getElementById(heading.id)
      ).filter(Boolean);

      let currentActive = '';
      const scrollPosition = window.scrollY + 150; // Offset for header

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
    handleScroll(); // Check initial position

    return () => window.removeEventListener('scroll', handleScroll);
  }, [content.headings]);

  // Show only first 6 headings unless "show more" is clicked
  const visibleHeadings = showAllHeadings ? content.headings : content.headings.slice(0, 6);
  const hasMoreHeadings = content.headings.length > 6;

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-blue-50">
      {/* Header with Back Button */}
      <div className="sticky top-0 z-50 bg-white/80 backdrop-blur-md border-b border-gray-200">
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
              {content.headings.length} sections • {content.references.length} references
            </div>
          </div>
        </div>
      </div>

      <div className="flex max-w-7xl mx-auto">
        {/* Sidebar - Left Side */}
        <aside className="w-64 min-h-screen bg-white/95 backdrop-blur-sm border-r border-gray-100">
          <div className="sticky top-20 p-4">
            <div className="mb-4">
              <button className="text-xs text-gray-400 hover:text-gray-600 font-medium uppercase tracking-wider transition-colors">
                Hide Outline
              </button>
            </div>
            
            <nav className="max-h-96 overflow-hidden">
              <ul className="space-y-0.5">
                {content.headings.length === 0 ? (
                  <li className="text-xs text-gray-400 py-2 px-2">No headings found</li>
                ) : (
                  visibleHeadings.map((heading) => (
                    <li key={heading.id}>
                      <button
                        onClick={() => scrollToElement(heading.id)}
                        className={`text-left w-full px-2 py-1.5 text-xs transition-all duration-200 rounded font-medium ${
                          activeHeading === heading.id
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
              
              {hasMoreHeadings && (
                <div className="mt-3 pt-2 border-t border-gray-100">
                  <button
                    onClick={() => setShowAllHeadings(!showAllHeadings)}
                    className="text-xs text-blue-600 hover:text-blue-700 font-medium flex items-center transition-colors"
                  >
                    {showAllHeadings ? (
                      <>
                        <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
                        </svg>
                        Show Less
                      </>
                    ) : (
                      <>
                        <svg className="w-3 h-3 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                        Show More ({content.headings.length - 6})
                      </>
                    )}
                  </button>
                </div>
              )}
            </nav>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-h-screen">
          <div className="max-w-4xl mx-auto p-8">
            <div className="bg-white rounded-2xl shadow-lg border border-gray-100 overflow-hidden">
              {/* Article Header */}
              <div className="bg-gradient-to-r from-blue-600 to-indigo-600 px-8 py-6">
                <div className="text-white">
                  <h1 className="text-2xl font-bold mb-2">Research Document</h1>
                  <p className="text-blue-100">Interactive web version with smart navigation</p>
                </div>
              </div>
              
              {/* Article Content */}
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
