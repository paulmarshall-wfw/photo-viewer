import fs from 'node:fs';
import { config } from '../config.js';
import { annotationBase, atomicWrite } from './local-annotations.js';

export interface StoryEntry {
  author: string;
  date: string;
  content: string;
  index: number;
}

export function getStoryPath(photoAbsolutePath: string, photoId?: string, forWrite = false): string {
  if (config.annotationStorage === 'local') {
    if (!photoId) throw new Error('A photo identifier is required to read or save local stories.');
    const local = `${annotationBase(photoId)}.story.md`;
    if (forWrite && !fs.existsSync(local) && fs.existsSync(photoAbsolutePath + '.story.md')) {
      atomicWrite(local, fs.readFileSync(photoAbsolutePath + '.story.md', 'utf8'));
    }
    if (forWrite || fs.existsSync(local)) return local;
  }
  return photoAbsolutePath + '.story.md';
}

export function readStory(photoAbsolutePath: string, photoId?: string): StoryEntry[] {
  const storyPath = getStoryPath(photoAbsolutePath, photoId);
  if (!fs.existsSync(storyPath)) return [];

  const text = fs.readFileSync(storyPath, 'utf-8');
  return parseStoryFile(text);
}

function parseStoryFile(text: string): StoryEntry[] {
  const entries: StoryEntry[] = [];

  // Skip frontmatter
  let body = text;
  if (body.startsWith('---')) {
    const endIndex = body.indexOf('---', 3);
    if (endIndex !== -1) {
      body = body.slice(endIndex + 3).trim();
    }
  }

  // Split by ## headings
  const sections = body.split(/^## /m).filter(Boolean);

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i].trim();
    const firstNewline = section.indexOf('\n');
    if (firstNewline === -1) continue;

    const heading = section.slice(0, firstNewline).trim();
    const content = section.slice(firstNewline + 1).trim();

    // Parse "Author — Date" or "Author - Date"
    const match = heading.match(/^(.+?)\s*[—\-–]\s*(.+)$/);
    if (match) {
      entries.push({
        author: match[1].trim(),
        date: match[2].trim(),
        content,
        index: i,
      });
    } else {
      entries.push({
        author: heading,
        date: '',
        content,
        index: i,
      });
    }
  }

  return entries;
}

export function appendStory(
  photoAbsolutePath: string,
  photoFilename: string,
  author: string,
  content: string,
  photoId?: string,
): void {
  const storyPath = getStoryPath(photoAbsolutePath, photoId, true);
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

  let existing = '';
  if (fs.existsSync(storyPath)) {
    existing = fs.readFileSync(storyPath, 'utf-8');
  } else {
    existing = `---\nphoto: ${photoFilename}\n---\n`;
  }

  const entry = `\n\n## ${author} — ${date}\n\n${content.trim()}\n`;
  atomicWrite(storyPath, existing.trimEnd() + entry);
}

export function editStory(
  photoAbsolutePath: string,
  entryIndex: number,
  newContent: string,
  photoId?: string,
): boolean {
  const entries = readStory(photoAbsolutePath, photoId);
  if (entryIndex < 0 || entryIndex >= entries.length) return false;

  entries[entryIndex].content = newContent.trim();
  rewriteStoryFile(photoAbsolutePath, entries, photoId);
  return true;
}

export function deleteStory(
  photoAbsolutePath: string,
  entryIndex: number,
  photoId?: string,
): boolean {
  const entries = readStory(photoAbsolutePath, photoId);
  if (entryIndex < 0 || entryIndex >= entries.length) return false;

  entries.splice(entryIndex, 1);
  rewriteStoryFile(photoAbsolutePath, entries, photoId);
  return true;
}

function rewriteStoryFile(photoAbsolutePath: string, entries: StoryEntry[], photoId?: string): void {
  const storyPath = getStoryPath(photoAbsolutePath, photoId, true);

  // Read frontmatter if exists
  let frontmatter = '';
  if (fs.existsSync(storyPath)) {
    const text = fs.readFileSync(storyPath, 'utf-8');
    if (text.startsWith('---')) {
      const endIndex = text.indexOf('---', 3);
      if (endIndex !== -1) {
        frontmatter = text.slice(0, endIndex + 3);
      }
    }
  }

  if (!frontmatter) {
    const filename = photoAbsolutePath.split('/').pop() || '';
    frontmatter = `---\nphoto: ${filename}\n---`;
  }

  if (entries.length === 0 && config.annotationStorage !== 'local') {
    fs.unlinkSync(storyPath);
    return;
  }

  let content = frontmatter + '\n';
  for (const entry of entries) {
    const heading = entry.date ? `${entry.author} — ${entry.date}` : entry.author;
    content += `\n## ${heading}\n\n${entry.content}\n`;
  }

  // An empty local story intentionally overrides source stories after the last entry is deleted.
  atomicWrite(storyPath, content);
}
