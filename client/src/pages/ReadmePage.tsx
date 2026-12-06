import guide from '../../../README.md?raw';
import { AppChrome } from '../components/layout/AppChrome.js';

const guideBlocks = guide.trim().split(/\r?\n\s*\r?\n/);

function GuideBlock({ block }: { block: string }) {
  // The bundled README uses headings, paragraphs and unordered lists.
  if (block.startsWith('# ')) return <h1>{block.slice(2)}</h1>;
  if (block.startsWith('## ')) return <h2>{block.slice(3)}</h2>;

  const lines = block.split(/\r?\n/);
  if (lines.every(line => line.startsWith('- '))) {
    return <ul>{lines.map(line => <li key={line}>{line.slice(2)}</li>)}</ul>;
  }

  return <p>{block}</p>;
}

export function ReadmePage() {
  return (
    <>
      <AppChrome />
      <main className="user-guide">
        {guideBlocks.map(block => <GuideBlock key={block} block={block} />)}
      </main>
    </>
  );
}
