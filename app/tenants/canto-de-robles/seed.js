'use strict';
// Datos iniciales de Canto de Robles (Pucón). Se aplican sólo al crear su base.
// Fotos: anuncio de Airbnb de la anfitriona (Sandra), convertidas a WEBP en public/media/fotos.

const f = (names) => names.map((n) => `/media/fotos/${n}.webp`);

const CABINS = [
  {
    slug: 'canto-de-robles', name: 'Canto de Robles', kind: 'cabana', capacity: 2, size_m2: null, bedrooms: 1,
    beds: '1 cama doble',
    tagline: 'Cabañita para dos, rodeada de bosque, a 10 minutos de Pucón',
    description: 'Una pequeña cabaña construida con mucho cariño y dedicación, en una parcela de 5.000 m² rodeada de naturaleza, donde también vive tu anfitriona, Sandra.\n'
      + 'Adentro: dormitorio con cama doble, living-comedor con chimenea a leña, cocina equipada y baño con ducha y agua caliente. Afuera: terraza con mesa, jardín con hortensias y bosque, y estacionamiento dentro de la parcela.\n'
      + 'Un lugar tranquilo para desconectarte, a unos 10 minutos en auto del centro de Pucón y a 9 minutos del Salto El Claro.',
    // Un emoji al inicio reemplaza al ✓ en la lista (se puede editar en Panel → Alojamientos).
    amenities: [
      '🔥 Chimenea a leña',
      '🌡️ Calefacción',
      '📶 Wifi',
      '💻 Zona de trabajo',
      '📺 Televisor HD con Roku',
      '🍳 Cocina equipada',
      '🍞 Horno y hervidor',
      '☕ Cafetera y café',
      '🧊 Refrigerador',
      '🍷 Ollas, platos y copas de vino',
      '🚿 Agua caliente',
      '💨 Secador de pelo',
      '🛏️ Ropa de cama',
      '🌿 Terraza con mesa al aire libre',
      '🎲 Juegos de mesa',
      '🚗 Estacionamiento gratuito en la parcela',
      '👋 La anfitriona te recibe',
    ],
    images: f([
      'cabana-atardecer', 'living-comedor', 'dormitorio', 'living', 'cocina', 'bano', 'cabana-exterior', 'terraza',
      'dormitorio-closet', 'puerta-dormitorio', 'cocina-lavaplatos', 'cocina-detalle', 'cabana-terraza', 'cabana-jardin',
      'cabana-noche', 'jardin-cerros', 'cabana-bosque', 'terraza-pasto', 'costado', 'acceso', 'hortensias-camino',
      'hortensias', 'porton-otono', 'camino-otono', 'jardin-otono', 'hortensias-otono', 'perros',
    ]),
    base_price: 70000, weekend_price: 70000, included_guests: 2, extra_guest_price: 0, min_nights: 2,
  },
];

const SETTINGS = {
  hold_minutes: '25',
  max_nights: '30',
  min_advance_days: '0',
  check_in_time: '16:00',
  check_out_time: '12:00',
  // ⚠️ WhatsApp de Sebastián mientras tanto: cambiar al de Sandra en Panel → Ajustes antes de entregar.
  whatsapp: '56995262862',
  phone: '+56 9 9526 2862',
  email: '',
  address: 'Pucón, Región de La Araucanía · a 10 min del centro',
  // Sólo transferencia. Mercado Pago se activa desde Panel → Pagos al ingresar el Access Token de Sandra.
  pay_webpay: '0',
  pay_mercadopago: '0',
  pay_transfer: '1',
  transfer_hours: '24',
  transfer_info: 'Banco: [completar]\nTipo de cuenta: [completar]\nN° de cuenta: [completar]\nTitular: [completar]\nRUT: [completar]\nEmail: [completar]',
  booking_note: 'Cabaña para 2 personas. Estadía mínima de 2 noches.',
};

// "Mi sitio": colores, tipografías, redes y opiniones (las vistas son a medida: tenants/canto-de-robles/views).
const CONTENT = {
  theme: { primary: '#00665f', dark: '#242727', accent: '#0eb56a', font_body: 'Sistema', font_display: 'Sistema' },
  brand: { tagline: 'Cabaña en el bosque, a 10 minutos de Pucón', logo: '' },
  hero: {
    eyebrow: 'Pucón · Región de La Araucanía', title: 'Despierta con el canto del bosque',
    subtitle: 'Una cabaña para dos, con chimenea a leña y jardín, a 9 minutos del Salto El Claro.', image: '/media/fotos/cabana-atardecer.webp',
  },
  about: { title: 'La Cabaña', host_name: 'Sandra', text: '', image: '/media/fotos/perros.webp' },
  location: { title: 'Cómo llegar', text: '', map_query: '-39.298124,-71.940065' },
  social: { instagram: 'https://www.instagram.com/cantoderobles_pucon/', facebook: '' },
  // Nota y categorías del anuncio de Airbnb (28-11-2026). Las reseñas (texto) las agrega la anfitriona en Panel → Mi sitio.
  reviews: {
    title: 'Opiniones reales de nuestros huéspedes',
    text: 'Calificaciones verificadas de huéspedes que se alojaron en la cabaña a través de Airbnb.',
    source: 'Airbnb',
    url: 'https://www.airbnb.cl/rooms/1527108296237097070',
    rating: 4.98, count: 44, badge: 'Favorito entre huéspedes · Superanfitriona',
    categories: [
      { label: 'Limpieza', score: 5.0 }, { label: 'Exactitud', score: 5.0 }, { label: 'Comunicación', score: 5.0 },
      { label: 'Calidad-precio', score: 5.0 }, { label: 'Check-in', score: 4.9 }, { label: 'Ubicación', score: 4.9 },
    ],
    highlights: [
      { label: 'Hospitalidad', count: 41 }, { label: 'Limpieza', count: 20 }, { label: 'Ubicación', count: 16 },
      { label: 'Espacios interiores', count: 11 }, { label: 'Comodidad', count: 10 }, { label: 'Equipamiento', count: 8 },
    ],
    items: [],
  },
  seo: {
    home_title: 'Canto de Robles · Cabaña en Pucón para dos',
    home_description: 'Cabaña para 2 personas en el bosque, a 10 minutos de Pucón y 9 del Salto El Claro. Chimenea a leña, jardín y reserva online.',
  },
};

module.exports = { name: 'Canto de Robles', cabins: CABINS, extras: [], settings: SETTINGS, content: CONTENT };
