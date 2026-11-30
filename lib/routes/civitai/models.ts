import type { Route } from '@/types';
import got from '@/utils/got';
import { parseDate } from '@/utils/parse-date';

interface CivitaiModelVersionImage {
    url?: string;
    width?: number;
}

interface CivitaiModelVersion {
    name?: string;
    baseModel?: string;
    description?: string | null;
    trainedWords?: string[];
    images?: CivitaiModelVersionImage[];
}

export interface CivitaiModelItem {
    id: number;
    name: string;
    type?: string;
    description?: string | null;
    lastVersionAt?: string;
    creator?: { username?: string };
    tags?: string[];
    modelVersions?: CivitaiModelVersion[];
}

const escapeHtml = (value: string): string => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

export function formatCivitaiModelDescription(item: CivitaiModelItem): string {
    const latestVersion = item.modelVersions?.[0];
    const metaLines: string[] = [];

    if (item.type) {
        metaLines.push(`<li><strong>Type:</strong> ${escapeHtml(item.type)}</li>`);
    }
    if (latestVersion?.baseModel) {
        metaLines.push(`<li><strong>Base Model:</strong> ${escapeHtml(latestVersion.baseModel)}</li>`);
    }
    if (latestVersion?.name) {
        metaLines.push(`<li><strong>Latest Version:</strong> ${escapeHtml(latestVersion.name)}</li>`);
    }
    if (item.creator?.username) {
        metaLines.push(`<li><strong>Creator:</strong> ${escapeHtml(item.creator.username)}</li>`);
    }
    const trainedWords = (latestVersion?.trainedWords ?? []).map((w) => w.trim()).filter(Boolean);
    if (trainedWords.length > 0) {
        metaLines.push(`<li><strong>Trigger Words:</strong> ${escapeHtml(trainedWords.join(', '))}</li>`);
    }
    const tags = (item.tags ?? []).map((t) => t.trim()).filter(Boolean);
    if (tags.length > 0) {
        metaLines.push(`<li><strong>Tags:</strong> ${escapeHtml(tags.join(', '))}</li>`);
    }

    const parts: string[] = [];
    if (metaLines.length > 0) {
        parts.push(`<ul>${metaLines.join('')}</ul>`);
    }

    const modelDesc = (item.description ?? '').trim();
    if (modelDesc) {
        parts.push(modelDesc);
    }

    const versionDesc = (latestVersion?.description ?? '').trim();
    if (versionDesc && versionDesc !== modelDesc) {
        parts.push(`<h3>Version Notes</h3>${versionDesc}`);
    }

    const images = (latestVersion?.images ?? [])
        .filter((image): image is { url: string; width?: number } => typeof image?.url === 'string' && image.url.length > 0)
        .map((image) => `<img src="${escapeHtml(image.width ? image.url.replace(/width=\d+\//, `width=${image.width}/`) : image.url)}">`)
        .join('\n');
    if (images) {
        parts.push(images);
    }

    return parts.join('\n');
}

export const route: Route = {
    path: '/models',
    categories: ['program-update'],
    example: '/civitai/models',
    parameters: {},
    features: {
        requireConfig: false,
        requirePuppeteer: false,
        antiCrawler: false,
        supportBT: false,
        supportPodcast: false,
        supportScihub: false,
        nsfw: true,
    },
    radar: [
        {
            source: ['civitai.com/'],
        },
    ],
    name: 'Latest models',
    maintainers: ['DIYgod'],
    handler,
    url: 'civitai.com/',
};

async function handler() {
    const { data } = await got(`https://civitai.com/api/v1/models`, {
        searchParams: {
            limit: 20,
            sort: 'Newest',
        },
    });

    const items = (data?.items ?? []).map((item: CivitaiModelItem) => ({
        title: item.name,
        link: `https://civitai.com/models/${item.id}`,
        description: formatCivitaiModelDescription(item),
        pubDate: item.lastVersionAt ? parseDate(item.lastVersionAt) : undefined,
        author: item.creator?.username,
        category: item.tags,
    }));

    return {
        title: `Civitai latest models`,
        link: `https://civitai.com/`,
        item: items,
    };
}
