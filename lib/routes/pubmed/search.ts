import { load } from 'cheerio';

import type { DataItem, Route } from '@/types';
import ofetch from '@/utils/ofetch';
import { parseDate } from '@/utils/parse-date';

interface PubMedSummaryAuthor {
    name?: string;
}

interface PubMedSummaryRecord {
    uid?: string;
    title?: string;
    pubdate?: string;
    sortpubdate?: string;
    source?: string;
    fulljournalname?: string;
    authors?: PubMedSummaryAuthor[];
}

interface PubMedSummaryPayload {
    result?: Record<string, PubMedSummaryRecord | string[]>;
}

const escapeHtml = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

export const parsePubMedAbstractsXml = (xml: string): Map<string, string> => {
    const map = new Map<string, string>();
    if (!xml?.trim()) {
        return map;
    }
    const $ = load(xml, { xml: true });
    $('PubmedArticle').each((_, article) => {
        const $article = $(article);
        const pmid = $article.find('MedlineCitation > PMID').first().text().trim();
        if (!pmid) {
            return;
        }
        const paragraphs = $article
            .find('Abstract AbstractText')
            .toArray()
            .map((node) => {
                const $node = $(node);
                const text = $node.text().replaceAll(/\s+/g, ' ').trim();
                if (!text) {
                    return '';
                }
                const label = ($node.attr('Label') ?? '').trim();
                return label ? `<p><strong>${escapeHtml(label)}:</strong> ${escapeHtml(text)}</p>` : `<p>${escapeHtml(text)}</p>`;
            })
            .filter(Boolean);
        if (paragraphs.length > 0) {
            map.set(pmid, paragraphs.join(''));
        }
    });
    return map;
};

export const parsePubMedSummaries = (ids: string[], payload: PubMedSummaryPayload, abstracts?: Map<string, string>): DataItem[] => {
    const result = payload?.result ?? {};
    const items: DataItem[] = [];
    for (const id of ids) {
        const rec = result[id];
        if (!rec || Array.isArray(rec)) {
            continue;
        }
        const title = (rec.title ?? '').replaceAll(/\s+/g, ' ').replace(/\.$/, '').trim();
        if (!title) {
            continue;
        }
        const link = `https://pubmed.ncbi.nlm.nih.gov/${id}/`;
        const authors = (rec.authors ?? [])
            .map((a) => a.name?.trim())
            .filter(Boolean)
            .join(', ');
        const journal = rec.fulljournalname || rec.source || 'PubMed';
        const rawDate = rec.sortpubdate || rec.pubdate || '';
        const parsed = rawDate ? parseDate(rawDate.replaceAll('/', '-')) : undefined;
        const abstractHtml = abstracts?.get(id) ?? '';
        const descParts = [
            `<p><strong>Journal:</strong> ${escapeHtml(journal)}</p>`,
            authors ? `<p><strong>Authors:</strong> ${escapeHtml(authors)}</p>` : '',
            rec.pubdate ? `<p><strong>Published:</strong> ${escapeHtml(rec.pubdate)}</p>` : '',
            abstractHtml,
            `<p><a href="${link}">Read on PubMed (PMID: ${id})</a></p>`,
        ].filter(Boolean);

        items.push({
            title,
            link,
            guid: `pubmed:${id}`,
            author: authors || journal,
            description: descParts.join(''),
            ...(parsed && !Number.isNaN(parsed.getTime()) ? { pubDate: parsed } : {}),
        });
    }
    return items;
};

export const route: Route = {
    path: '/search/:query',
    name: 'Search Results',
    categories: ['journal'],
    example: '/pubmed/search/prompt+engineering',
    parameters: {
        query: 'PubMed search query string (URL-encoded)',
    },
    maintainers: ['claude'],
    description: 'Latest PubMed articles matching a query via official NCBI E-utilities.',
    url: 'pubmed.ncbi.nlm.nih.gov',
    handler: async (ctx) => {
        const query = decodeURIComponent(ctx.req.param('query') ?? '').trim();
        if (!query) {
            throw new Error('PubMed search query is required');
        }
        const searchRes = await ofetch<{ esearchresult?: { idlist?: string[] } }>('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi', {
            query: {
                db: 'pubmed',
                term: query,
                sort: 'pub date',
                retmode: 'json',
                retmax: 25,
            },
        });
        const ids = searchRes?.esearchresult?.idlist ?? [];
        if (!ids.length) {
            throw new Error(`No PubMed articles found for query: ${query}`);
        }
        const idParam = ids.join(',');
        const fetchAbstractXml = async () => {
            try {
                return await ofetch<string>('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi', {
                    query: {
                        db: 'pubmed',
                        id: idParam,
                        retmode: 'xml',
                    },
                    responseType: 'text',
                });
            } catch {
                return '';
            }
        };
        const [summaryRes, abstractXml] = await Promise.all([
            ofetch<PubMedSummaryPayload>('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi', {
                query: {
                    db: 'pubmed',
                    id: idParam,
                    retmode: 'json',
                },
            }),
            fetchAbstractXml(),
        ]);
        const abstracts = parsePubMedAbstractsXml(abstractXml);
        const item = parsePubMedSummaries(ids, summaryRes, abstracts);
        return {
            title: `PubMed Search: ${query}`,
            link: `https://pubmed.ncbi.nlm.nih.gov/?term=${encodeURIComponent(query)}&sort=date`,
            item,
        };
    },
};
