import { IMG } from "@/lib/catalog-data";
import type { ItemGroup, Order, Outlet, Product, SiteSettings } from "./types";

// Fallback data used only when ERPNEXT_URL/API credentials are not
// configured (local dev, or before the integration is wired up), so the
// site keeps rendering instead of hard-failing.
export const mockProducts: Product[] = [];

// Empty on purpose: no placeholder categories; the real tree comes from ERPNext
// (see getItemGroupChildren in products.ts).
export const mockItemGroups: ItemGroup[] = [];

export const mockOutlets: Outlet[] = [
  {
    code: "XSC",
    name: "X-SHA Cikiray",
    city: "Tasikmalaya",
    territory: null,
    whatsapp: "6288299633581",
    latitude: -7.3274,
    longitude: 108.2207,
    warehouse: "SELLING AREA XSC - X",
    image: IMG.office,
    description: "Outlet flagship X-SHA dengan koleksi fashion dan kebutuhan rumah tangga lengkap.",
  },
  {
    code: "XCW",
    name: "X-SHA Ciawi",
    city: "Ciawi",
    territory: null,
    whatsapp: "6288299633581",
    latitude: -7.3691,
    longitude: 108.2027,
    warehouse: "SELLING AREA XCW - X",
    image: null,
    description: null,
  },
  {
    code: "PSR",
    name: "X-SHA Pasar",
    city: "Tasikmalaya",
    territory: null,
    whatsapp: "6288299633581",
    latitude: -7.3255,
    longitude: 108.2145,
    warehouse: "SELLING AREA PSR - X",
    image: null,
    description: null,
  },
  {
    code: "XPY",
    name: "X-SHA Panyingkiran",
    city: "Tasikmalaya",
    territory: null,
    whatsapp: "6288299633581",
    latitude: -7.3402,
    longitude: 108.2384,
    warehouse: "SELLING AREA XPY - X",
    image: null,
    description: null,
  },
];

export const mockOrders: Order[] = [
  { id: "DEMO-0001", date: "2026-08-14", status: "Selesai", total: 1250000 },
  { id: "DEMO-0002", date: "2026-08-08", status: "Selesai", total: 545000 },
];

// Mirrors the real content seeded into ERPNext's "Site Settings" doctype,
// for local dev without ERPNext credentials configured.
export const mockSiteSettings: SiteSettings = {
  heroHeadline: "X-Tra Ordinary Shopping Ambience",
  heroSubtext: "Fashion, kebutuhan harian, kasur & karpet, sampai elektronik. Belanja langsung di 16+ outlet X-SHA se-Priangan Timur, atau pesan lewat WhatsApp.",
  heroCtaPrimaryLabel: "Mulai Belanja Sekarang",
  heroCtaPrimaryLink: "/katalog",
  heroCtaSecondaryLabel: "Member Area",
  heroCtaSecondaryLink: "/akun",
  heroSlides: [
    { image: IMG.hero, alt: "Ilustrasi outlet X-SHA di tengah kota Tasikmalaya" },
    { image: IMG.office, alt: "Outlet X-SHA tampak depan" },
  ],

  whatsappNumber: "6282115048784",
  contactPhoneDisplay: "+62 821-1504-8784",
  contactEmail: "info@x-sha.id",
  hqAddress: "Jl. Garut - Tasikmalaya No.103, Cintaraja, Kec. Singaparna, Tasikmalaya, Jawa Barat",

  servicesHeading: "Kenapa Belanja di X-SHA",
  services: [
    { icon: "egg", label: "Promo Telur", description: "Harga spesial tiap Senin & Kamis" },
    { icon: "content_cut", label: "Gratis Vermak", description: "Untuk setiap belanja fashion" },
    { icon: "local_shipping", label: "Gratis Ongkir", description: "Sampai 15 km dari outlet" },
    { icon: "chat", label: "Pesan via WhatsApp", description: "Tanpa perlu keluar rumah" },
    { icon: "card_membership", label: "Poin Member", description: "Terkumpul tiap belanja" },
    { icon: "storefront", label: "16+ Outlet", description: "Tersebar di Priangan Timur" },
  ],

  ctaBannerHeading: "Ada Outlet X-SHA di Dekat Anda",
  ctaBannerBody: "16+ outlet tersebar di Tasikmalaya dan Priangan Timur. Cek stok di outlet terdekat sebelum berangkat, atau tanya dulu lewat WhatsApp.",
  ctaBannerButtonLabel: "Temukan Outlet Terdekat",
  ctaBannerButtonLink: "/kontak",

  aboutHeroTitle: "X-Tra Ordinary Shopping Ambience",
  aboutHeroBody: "PT. Meta Global Triasha, yang lebih dikenal sebagai X-SHA, berdiri di Tasikmalaya sejak 2006. Sekarang X-SHA punya 16+ outlet di Priangan Timur yang menjual fashion, kebutuhan harian, kasur & karpet, hingga elektronik, dengan produk yang terjamin halal.",
  aboutOfficeImage: IMG.office,
  aboutHighlights: [
    { icon: "storefront", tone: "primary", title: "16+ Outlet", description: "Tersebar di Tasikmalaya dan sekitarnya, dari Singaparna sampai Ciawi." },
    { icon: "verified", tone: "secondary", title: "Produk Kurasi", description: "Barang dipilih dulu sebelum masuk rak, termasuk memastikan kehalalannya." },
    { icon: "thumb_up", tone: "primary", title: "Layanan Prima", description: "Tim di setiap outlet siap bantu Anda menemukan barang yang dicari." },
    { icon: "payments", tone: "secondary", title: "Promo Rutin", description: "Ada promo baru setiap minggu, plus harga khusus untuk member." },
    { icon: "local_shipping", tone: "primary", title: "Gratis Ongkir", description: "Nikmati Gratis Biaya Pengiriman hingga 15 KM untuk setiap belanja di X-Sha." },
    { icon: "egg", tone: "primary", title: "Promo Telur Setiap Senin dan Kamis", description: "Setiap Senin & Kamis ada harga spesial untuk kebutuhan telur keluarga." },
    { icon: "content_cut", tone: "primary", title: "Gratis Vermak", description: "Belanja fashion di X-Sha, vermak sesuai keinginanmu tanpa biaya tambahan!" },
    { icon: "chat", tone: "primary", title: "Belanja Via Whatsapp", description: "Nggak perlu keluar rumah, kebutuhanmu bisa dipesan langsung lewat WhatsApp." },
  ],
  aboutMisi: [
    "Menyediakan produk yang berkualitas dan halal",
    "Memberikan pelayanan yang memuaskan & berkesan",
    "Memberikan kesejahteraan kepada semua unsur yang terlibat ( Karyawan, Owner, Investor )",
    "Memberikan manfaat yang besar untuk masyarakat lingkungan sekitar",
    "Memberikan kontribusi terhadap kejayaan islam",
  ],
  aboutVisiQuote: "Menjadi perusahaan perdagangan multinasional yang menyediakan produk berkualitas dan halal untuk kebutuhan masyarakat di dunia dengan menjunjung tinggi prinsip-prinsip syariat agama islam.",
  statMemberCount: 80000,
  statMemberLabel: "Member Setia",
  statProductCount: 65000,
  statProductLabel: "Item Produk",
  statEmployeeCount: 300,
  statEmployeeLabel: "Karyawan",

  footerTagline: "X-Tra Ordinary Shopping Ambience sejak 2006. Menghadirkan produk berkualitas tinggi dengan sentuhan kearifan lokal di 16+ outlet kami.",
  instagramUrl: "https://www.instagram.com/xsha.id/?hl=id",
  youtubeUrl: "https://www.youtube.com/channel/UCS2M2DshFeW2yWKo5JVuRUw",
  copyrightSuffix: "X-SHA. X-Tra Ordinary Shopping Ambience. All Rights Reserved.",

  promoPageHeading: "Penawaran Terbaik Untuk Anda",
  promoPageSubtext: "Harga spesial berlaku terbatas di seluruh outlet X-SHA dan pemesanan online via WhatsApp.",
  katalogPageHeading: "Katalog Filter",
  katalogPageSubtext: "Temukan kebutuhan Anda",
  blogPageHeading: "Blog X-SHA",
  blogPageSubtext: "Tips, inspirasi belanja, dan cerita seputar produk kami.",
  kontakPageHeading: "Kontak & Outlet",
  kontakPageSubtext: "Hubungi kami atau kunjungi outlet X-SHA terdekat.",
};
