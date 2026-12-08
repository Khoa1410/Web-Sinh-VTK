export const articles = [
  {
    slug: 'phien-ma-nguoc',
    title: 'Phiên mã ngược',
    summary: 'Phiên mã ngược dùng RNA làm khuôn để tạo DNA bổ sung, thường gọi là cDNA.',
    image: { src: './images/phien-ma-nguoc.png', alt: 'Hai bàn tay đeo găng xanh cầm một đĩa Petri' },
    source: {
      name: 'Học liệu Mở Việt Nam (VOER)',
      url: 'https://www.voer.edu.vn/m/su-phien-ma/a72951e7',
    },
  },
  {
    slug: 'cong-nghe-nhan-dong',
    title: 'Công nghệ nhân dòng',
    summary: 'Nhân dòng phân tử tạo nhiều bản sao của một đoạn DNA để lưu giữ và nghiên cứu trình tự đó.',
    image: { src: './images/cong-nghe-nhan-dong.png', alt: 'Một người đeo kính đứng cạnh cừu trắng' },
    source: {
      name: 'Viện Chăn nuôi và Thú y Việt Nam',
      url: 'https://vcn.org.vn/khoa-hoc-cong-nghe/lan-dau-viet-nam-nhan-ban-thanh-cong-lon-i',
    },
  },
  {
    slug: 'y-nghia-phien-ma-nguoc',
    title: 'Mối liên hệ giữa công nghệ nhân dòng và phiên mã ngược',
    summary: 'cDNA là dạng DNA của một bản phiên mã RNA, nhờ đó thông tin từ RNA có thể được lưu giữ và nhân dòng dưới dạng DNA.',
    topicSummary: 'Phiên mã ngược tạo DNA bổ sung (cDNA) từ mRNA. Công nghệ nhân dòng tạo nhiều bản sao của đoạn cDNA đó để lưu giữ và nghiên cứu thông tin trong bản phiên mã ban đầu.',
    image: { src: './images/moi-lien-he.png', alt: 'Ba học sinh quan sát cây và mẫu vật trong phòng thực hành' },
    source: {
      name: 'Tạp chí Khoa học ĐHQGHN',
      url: 'https://js.vnu.edu.vn/NST/article/view/990',
    },
  },
];

export function articlePath(slug) {
  return `./bai-viet/${slug}.html`;
}

export const topicPages = articles.map(({ slug, title }) => ({ path: articlePath(slug), title }));

export async function readPage(page) {
  const response = await fetch(page.path);
  if (!response.ok) throw new Error(`HTTP ${response.status} (${page.path})`);
  const document = new DOMParser().parseFromString(await response.text(), 'text/html');
  return { ...page, document };
}

export function readKnowledgeLinks(document) {
  const links = new Map();
  for (const link of document.querySelectorAll('main a.article-card[href]')) {
    const file = link.getAttribute('href').match(/^\.\/([\w-]+\.html)$/)?.[1];
    const title = link.querySelector('h2')?.textContent.trim();
    if (file && file !== 'index.html' && title) links.set(file, { path: './kien-thuc/' + file, title });
  }
  return [...links.values()];
}

export function createStudyPageLoader() {
  let pending;
  let cached;

  async function load() {
    const catalogue = readPage({ path: './kien-thuc/index.html', title: 'Kiến thức' }).catch(() => null);
    const topics = Promise.allSettled(topicPages.map(readPage));
    const directory = await catalogue;
    const links = directory ? readKnowledgeLinks(directory.document) : [];
    const results = [...await topics, ...await Promise.allSettled(links.map(readPage))];
    const pages = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
    const complete = Boolean(directory && links.length && pages.length === results.length);
    const data = { directory, pages, complete };
    if (complete) cached = data;
    return data;
  }

  return () => cached ?? (pending ??= load().finally(() => { pending = undefined; }));
}
