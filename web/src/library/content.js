export const articles = [
  {
    slug: 'phien-ma-nguoc',
    title: 'Phiên mã ngược',
    summary: 'Phiên mã ngược dùng RNA làm khuôn để tạo DNA bổ sung, thường gọi là cDNA.',
    source: {
      name: 'Học liệu Mở Việt Nam (VOER)',
      url: 'https://www.voer.edu.vn/m/su-phien-ma/a72951e7',
    },
  },
  {
    slug: 'cong-nghe-nhan-dong',
    title: 'Công nghệ nhân dòng',
    summary: 'Nhân dòng phân tử tạo nhiều bản sao của một đoạn DNA để lưu giữ và nghiên cứu trình tự đó.',
    source: {
      name: 'Viện Chăn nuôi và Thú y Việt Nam',
      url: 'https://vcn.org.vn/khoa-hoc-cong-nghe/lan-dau-viet-nam-nhan-ban-thanh-cong-lon-i',
    },
  },
  {
    slug: 'y-nghia-phien-ma-nguoc',
    title: 'Ý nghĩa của phiên mã ngược trong công nghệ nhân dòng',
    summary: 'cDNA là dạng DNA của một bản phiên mã RNA, nhờ đó thông tin từ RNA có thể được lưu giữ và nhân dòng dưới dạng DNA.',
    source: {
      name: 'Tạp chí Khoa học ĐHQGHN',
      url: 'https://js.vnu.edu.vn/NST/article/view/990',
    },
  },
];

export function articlePath(slug) {
  return `./bai-viet/${slug}.html`;
}
