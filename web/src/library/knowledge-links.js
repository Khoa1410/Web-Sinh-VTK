const directory = new URL('../../kien-thuc/', import.meta.url);

const groups = {
  'rna.html': ['rna', 'arn', 'axit ribonucleic', 'acid ribonucleic', 'ribonucleic acid'],
  'rna.html#cau-tao': ['ribose'],
  'rna.html#mrna': ['mrna', 'arnm', 'rna thông tin'],
  'rna.html#trna': ['trna', 'arnt', 'rna vận chuyển'],
  'rna.html#rrna': ['rrna', 'arnr', 'rna ribosome'],
  'dna.html': ['dna', 'adn', 'axit deoxyribonucleic', 'acid deoxyribonucleic', 'deoxyribonucleic acid'],
  'dna.html#cau-truc': ['deoxyribose'],
  'dna.html#dna-bo-sung': ['cdna', 'dna bổ sung', 'adn bổ sung'],
  'enzyme.html': ['enzyme', 'enzym', 'enzim', 'enzime', 'chất xúc tác sinh học', 'rna polymerase', 'dna polymerase', 'reverse transcriptase'],
  'enzyme.html#co-chat': ['cơ chất'],
  'protein.html': ['protein', 'prôtêin', 'prô-tê-in'],
  'protein.html#cau-tao': ['polypeptide', 'polypeptit', 'axit amin', 'acid amin'],
  'nucleotide.html': ['nucleotide', 'nucleotit', 'nucleôtit', 'nuclêôtit'],
  'nucleotide.html#cau-tao': ['nhóm phosphate', 'đường năm carbon'],
  'nucleotide.html#base-nito': ['base nitơ'],
  'nhiem-sac-the.html': ['nhiễm sắc thể', 'nhiem sac the', 'nst', 'chromosome', 'chromosomes'],
  'nhiem-sac-the.html#cau-tao': ['chất nhiễm sắc', 'chat nhiem sac', 'histone', 'histones', 'chromatin'],
  'nhiem-sac-the.html#nhiem-sac-tu': ['nhiễm sắc tử', 'nhiem sac tu', 'cromatit', 'crômatit', 'chromatid', 'chromatids', 'tâm động', 'tam dong', 'centromere', 'centromeres'],
  'nhiem-sac-the.html#dau-mut': ['đầu mút nhiễm sắc thể', 'dau mut nhiem sac the', 'đầu mút nst', 'dau mut nst', 'telomere', 'telomeres'],
  'intron-exon.html': ['intron và exon', 'intron va exon', 'exon và intron', 'exon va intron'],
  'intron-exon.html#intron': ['intron', 'introns'],
  'intron-exon.html#exon': ['exon', 'exons'],
  'intron-exon.html#cat-noi': ['cắt nối thay thế', 'cat noi thay the', 'alternative splicing'],
  'telomerase.html': ['telomerase', 'enzyme telomerase', 'enzym telomerase'],
  'retrovirus.html': ['retrovirus', 'retroviruses', 'retrovirut'],
  'primer.html': ['primer', 'primers', 'đoạn mồi', 'doan moi'],
  'vector.html': ['vector', 'vectors', 'vector nhân dòng', 'cloning vector', 'vectơ', 'véc-tơ', 'véc tơ'],
  'plasmid.html': ['plasmid', 'plasmids', 'plasmit'],
};

const destinations = new Map();
const forms = new Set();
for (const [path, aliases] of Object.entries(groups)) {
  const url = new URL(path, directory);
  for (const alias of aliases) {
    destinations.set(alias, url);
    forms.add(alias);
    forms.add(alias.normalize('NFD'));
  }
}

const alternatives = [...forms].sort((a, b) => b.length - a.length)
  .map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replaceAll(' ', '\\s+'));
const word = '[\\p{L}\\p{N}\\p{M}_]';
const termPattern = new RegExp('(?<!' + word + ')(?:' + alternatives.join('|') + ')(?!' + word + ')', 'giu');
const textBlock = 'h1,h2,h3,h4,h5,h6,p,li,th,td,dt,dd,figcaption,blockquote';
const excluded = 'a,button,form,nav,pre,code,[hidden],[aria-hidden="true"],#search-results';

export function linkKnowledgeTerms(root, currentPath = new URL(root.ownerDocument.URL).pathname) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, doc.defaultView.NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent.closest(textBlock) && !parent.closest(excluded)) nodes.push(node);
  }

  for (const node of nodes) {
    let fragment;
    let offset = 0;
    for (const match of node.data.matchAll(termPattern)) {
      const key = match[0].toLowerCase().normalize('NFC').replace(/\s+/gu, ' ');
      const target = destinations.get(key);
      if (!target || target.pathname === currentPath) continue;

      const link = doc.createElement('a');
      link.className = 'knowledge-term';
      link.href = target.href;
      link.textContent = match[0];
      fragment ??= doc.createDocumentFragment();
      fragment.append(node.data.slice(offset, match.index), link);
      offset = match.index + match[0].length;
    }
    if (!fragment) continue;
    fragment.append(node.data.slice(offset));
    node.replaceWith(fragment);
  }
}
