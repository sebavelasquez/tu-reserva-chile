'use strict';
// Datos iniciales de Cabañas Conguillío (cliente nº 1). Se aplican sólo al crear su base.

const r = (ids) => ids.map((id) => `/media/rooms/${id}.webp`);

const COMMON = ['Cocina equipada', 'Aire acondicionado', 'Ventanas termopanel', 'Baño con ducha y agua caliente', 'Terraza', 'Estacionamiento', 'Frigobar', 'Tinaja privada (servicio opcional)'];

const CABINS = [
  {
    slug: 'amaro', name: 'Cabaña Amaro', kind: 'cabana', capacity: 4, size_m2: 40, bedrooms: 1,
    beds: '1 cama doble · 2 camas individuales',
    tagline: 'Vista a los árboles, rodeada de bosque nativo',
    description: 'Cabaña de una habitación con una hermosa vista hacia los árboles, rodeada de bosque nativo. Cuenta con cocina equipada, aire acondicionado, ventanas termopanel, terraza y estacionamiento. Servicio extra de tinaja privada.',
    amenities: COMMON,
    images: r(['593267_11d5d1da80f341c7b0ffa4651daba0ae', '593267_29d6e3e42c15490c946ebe7d3e498f7a', '2c6bd9_a87001dfaeed48e78b7f3f4186482386', '593267_952c23a6f68f4b9882074f3ff9f92c85', '593267_8274490719d8471b8c619f978f5ba4d4', '593267_01cd480d801f433bb726c3b36df503cf', '593267_4d5f956e3db1437789f965991d814c15', '593267_5384faa098f64cd8b0d96d41391fc4fb', '593267_19699c3bd0154b8fbd8de3fbbe2f6318']),
    base_price: 89989, weekend_price: 89989,
  },
  {
    slug: 'cipres', name: 'Cabaña Ciprés', kind: 'cabana', capacity: 4, size_m2: 36, bedrooms: 1,
    beds: '1 cama doble · 2 camas individuales',
    tagline: 'Monoambiente ideal para parejas o familias',
    description: 'Cabaña monoambiente, ideal para parejas solas o con hijos. Privacidad y seguridad, aire acondicionado, ventanas termopanel, terraza, cocina equipada y estacionamiento. Inserta en medio del bosque nativo, podrás disfrutar de un reparador descanso y conexión con la naturaleza.',
    amenities: COMMON,
    images: r(['593267_faf0947a10794da6b4318c5648a1a1cd', '593267_5905f0849c36417aab51f5b5005b617b', '593267_011fb6149548483daad67c893fae1747', '593267_14923236245749fdb4e6ec30ac95de9b', '593267_1a358de028cf4620a50e584af223fca8', '593267_06938bac466a4d0088df31875f78b87f', '593267_3bac12fdbd9b416ba30158a62c24a2e0', '593267_5c13ee112d61465c80c4689fd5e873a4']),
    base_price: 89989, weekend_price: 89989,
  },
  {
    slug: 'coihue', name: 'Cabaña Coihue', kind: 'cabana', capacity: 4, size_m2: 36, bedrooms: 1,
    beds: '1 cama doble · 2 camas individuales',
    tagline: 'Descanso reparador en medio del bosque',
    description: 'Cabaña monoambiente, ideal para parejas solas o con hijos. Privacidad y seguridad, aire acondicionado, ventanas termopanel, terraza, cocina equipada y estacionamiento. Inserta en medio del bosque nativo, podrás disfrutar de un reparador descanso y conexión con la naturaleza.',
    amenities: COMMON,
    images: r(['593267_7fc18af2f1f644e1824fda371427ca39', '593267_06938bac466a4d0088df31875f78b87f', '593267_1a358de028cf4620a50e584af223fca8', '593267_14923236245749fdb4e6ec30ac95de9b', '593267_011fb6149548483daad67c893fae1747', '593267_5905f0849c36417aab51f5b5005b617b', '593267_3bac12fdbd9b416ba30158a62c24a2e0', '593267_5c13ee112d61465c80c4689fd5e873a4']),
    base_price: 89989, weekend_price: 89989,
  },
  {
    slug: 'renato', name: 'Cabaña Renato', kind: 'cabana', capacity: 4, size_m2: 35, bedrooms: 1,
    beds: '1 cama doble · 2 camas individuales',
    tagline: 'En altura, sobre las copas de los árboles',
    description: 'Cabaña en altura de una habitación, con una hermosa vista sobre las copas de los árboles, rodeada de bosque nativo. Cuenta con cocina equipada, aire acondicionado, ventanas termopanel, terraza y estacionamiento. Servicio extra de tinaja privada.',
    amenities: COMMON,
    images: r(['2c6bd9_f67fd82d37a74ae5ba1da0f963ba83f5', '2c6bd9_fb6f7ba1e6e4419bb120a79cca9582be', '2c6bd9_b5ca64a9f2084db4aaaad11fa746c3c5', '2c6bd9_b03132fb8e9a4a9ebb3cdf8069392e7e', '593267_5588244647e9450296912dae06c951d3', '593267_b0fc2e64e03e473b9cd624ca71d63052', '593267_1e544cbb590e41e6ac189ea066f3c870']),
    base_price: 89989, weekend_price: 89989,
  },
  {
    slug: 'lleuque', name: 'Cabaña Lleuque', kind: 'cabana', capacity: 5, size_m2: 50, bedrooms: 2,
    beds: '2 camas dobles · 2 camas individuales',
    tagline: 'Dos habitaciones, hasta 5 personas',
    description: 'Cabaña para máximo 5 personas, con 2 habitaciones, completamente equipada y con terraza. Rodeada de naturaleza y tranquilidad. Cuenta con cocina equipada, ventanas termopanel y aire acondicionado. Servicio adicional de tinaja privada.',
    amenities: COMMON,
    images: r(['593267_102a7b5e9abc4140bef2abb4c80edb78', '593267_e5972723d3f94b04a8e2a173deea8dd6', '593267_839cb90a1aad4d8eb8100edf4f3aa88a', '593267_6a17f51d2f59475284457a31f26eeb47', '593267_e6e51232587b48febebbe1a05ee5c9fc', '593267_0b5748ddd59c433c81903f4302d8ee4a', '593267_3c88f929e686499d9aa703cc1de7dcc3', '593267_00e3ae85f54d4f36808f84a5d8603afc', '593267_2a10460f27df4bc4a5537a5769313c63', '593267_38b18948ef4049cf952e7eeea7ad8280']),
    base_price: 100000, weekend_price: 100000,
  },
  {
    slug: 'domo-escorial', name: 'Domo Escorial', kind: 'domo', capacity: 3, size_m2: 28, bedrooms: 1,
    beds: '1 cama doble · 1 cama individual',
    tagline: 'Glamping con vista a la colada de lava de 1751',
    description: 'Un nuevo concepto de alojamiento con todo el equipamiento para una experiencia de conexión con la naturaleza indómita de la Araucanía. Para llegar caminas 150 metros por un sendero en medio del bosque, entre cipreses de la cordillera, avellanos, coihues, pilo pilo, radal, laurel, lleuque y robles. Cocina moderna, baño con ducha y agua caliente, frigobar, aire acondicionado y terraza, con una vista excepcional a la colada de escoria originada en la erupción del volcán Llaima en 1751.',
    amenities: ['Cocina equipada', 'Aire acondicionado', 'Baño con ducha y agua caliente', 'Terraza', 'Frigobar', 'Sendero de 150 m por el bosque', 'Vista al escorial del Llaima', 'Tinaja privada (servicio opcional)'],
    images: r(['593267_a3d7e77d23dc43d383d79cbcf03a548a', '593267_b6f48f4edbc1441abebad563ffcf7cb5', '593267_69011b4b1a4a45ccbf07c7192d50291e', '593267_28076b45d606452f9b13f99b0094a8a1', '593267_3dc0e4794e944f6f9f75e5489bc5a4ed', '593267_84573cd4c19d4cd68e5413f387f55f79', '593267_09669d7564724718aeaeb02b56e838c3', '593267_949d1bd18900462f803b65944de60a7e', '593267_de86faad2dee4a37b0a3c1a86c182c5e', '593267_e182dfeaa9e949799bfca917e68f2a97']),
    base_price: 89989, weekend_price: 89989,
  },
  {
    slug: 'domo-liquen', name: 'Domo Liquen', kind: 'domo', capacity: 4, size_m2: 35, bedrooms: 1,
    beds: '1 cama doble (1er nivel) · 2 camas individuales (2º nivel)',
    tagline: 'Escapada romántica o familiar frente al escorial',
    description: 'Espectacular domo, perfecto para una escapada romántica o familiar, inserto en medio del bosque y con una gran vista al escorial del volcán Llaima. Una cama de 2 plazas en el primer nivel y 2 camas individuales en el segundo. Cocina equipada, aire acondicionado, ducha con agua caliente y terraza. Como servicio adicional, una exquisita tinaja de agua caliente con hidromasaje para contemplar el cielo estrellado.',
    amenities: ['Cocina equipada', 'Aire acondicionado', 'Baño con ducha y agua caliente', 'Terraza', 'Frigobar', 'Dos niveles', 'Vista al escorial del Llaima', 'Tinaja con hidromasaje (servicio opcional)'],
    images: r(['593267_1caf1ab3f4be4403b1a5b727e4f77ec1', '593267_9c461c82301f4b959a3b6b8ca9a5a130', '593267_7301ffa52b1146b1874125b480d00b47', '593267_70962018f0f041358c4fd708bb69104b', '593267_a7219a5a54f6430ab913e57362d5ca9e', '593267_4356bc720acb49c1b59ac278ddf3da4a', '593267_afd9b757d1524f3f92adc73e8dc81a13', '593267_0005db0497014d86a182381400fd1fba', '593267_fdb8333cebcc451084e47b7e1aab1790', '593267_bb5a8bc01ac84ddbbc275558a75016e5']),
    base_price: 89989, weekend_price: 89989,
  },
  {
    slug: 'domo-magma', name: 'Domo Magma', kind: 'domo', capacity: 3, size_m2: 24, bedrooms: 1,
    beds: '1 cama doble · 1 cama individual',
    tagline: 'Estufa a leña y vista volcánica',
    description: 'Un nuevo concepto de alojamiento con todo el equipamiento para una experiencia de conexión con la naturaleza de la Araucanía. Llegas por un sendero de 150 metros en medio del bosque nativo. Cocina moderna, baño con ducha y agua caliente, frigobar, estufa a leña y terraza, con vista excepcional a la colada de escoria originada en la erupción del volcán Llaima en 1751.',
    amenities: ['Cocina equipada', 'Estufa a leña', 'Baño con ducha y agua caliente', 'Terraza', 'Frigobar', 'Sendero de 150 m por el bosque', 'Vista al escorial del Llaima', 'Tinaja privada (servicio opcional)'],
    images: r(['593267_3b5f69026c0f43a6ae919e8f17386330', '593267_462e62acaa584f3fad5f372e2a36c711', '593267_addbebfbc2ee44fe92812bcf8af31e00', '593267_8068772615ba4c9b93a1b9790c23eaac', '593267_62f21095319048f2b6c5f13b73698a15', '593267_d96650f096194fb4adf2b702095742b7', '593267_68fecaaf568a48058ae527c355b94caf', '593267_d48dfebea1ac4674bd9e892c2e252fbf', '593267_1aafdd1eb85f4eaeb2464c9de870f75d']),
    base_price: 89989, weekend_price: 89989,
  },
];

const EXTRAS = [
  {
    name: 'Tinaja privada', description: 'Tinaja de agua caliente para relajarte bajo el cielo estrellado. Elige cuántas noches quieres usarla.',
    price: 35000, compare_price: null, pricing: 'nightly_qty', max_qty: 30, min_nights: 1, is_promo: 0, active: 1, sort: 1,
    image: '/media/2c6bd9_e339fa87e8434cc48411f9fe749b03a2.webp',
  },
  {
    name: 'Promo: 1 noche de tinaja a $1', description: 'Reservando 3 noches o más, una noche de tinaja privada te cuesta sólo $1.',
    price: 1, compare_price: 35000, pricing: 'per_stay', max_qty: 1, min_nights: 3, is_promo: 1, active: 1, sort: 0,
    image: '/media/2c6bd9_bfbc9f439699443f88a0f9a95669f91a.webp',
  },
  {
    name: 'Saco de leña extra', description: 'Leña seca adicional para la estufa o fogón. (Ejemplo: actívalo desde el panel si lo ofreces.)',
    price: 8000, compare_price: null, pricing: 'per_stay', max_qty: 3, min_nights: 1, is_promo: 0, active: 0, sort: 2,
    image: null,
  },
];

const SETTINGS = {
  hold_minutes: '25',
  max_nights: '30',
  min_advance_days: '0',
  check_in_time: '15:00',
  check_out_time: '12:00',
  whatsapp: '56973582671',
  phone: '+56 9 7358 2671',
  email: 'cabanasconguillio@gmail.com',
  address: 'Ruta Melipeuco – Conguillío, Km 4, Melipeuco, Región de La Araucanía',
  pay_webpay: '1',
  pay_mercadopago: '1',
  pay_transfer: '1',
  transfer_hours: '24',
  transfer_info: 'Banco: [completar]\nTipo de cuenta: [completar]\nN° de cuenta: [completar]\nTitular: [completar]\nRUT: [completar]\nEmail: cabanasconguillio@gmail.com',
  booking_note: 'Niños menores de 4 años que duermen con sus padres no pagan (no se ingresan en la reserva). Desde los 4 años se ingresan como adultos.',
};

// Contenido de "Mi sitio": Conguillío usa vistas a medida (tenants/conguillio/views), así que esto
// sólo define logo, colores/tipografías, anfitrión, la foto para compartir en redes,
// el mapa de Contacto (location.map_query) y las redes del pie y de Contacto.
const CONTENT = {
  theme: { primary: '#397dcf', dark: '#002e5d', accent: '#41baae', font_body: 'Nunito Sans', font_display: 'Montserrat' },
  brand: { tagline: 'Cabañas y domos con tinaja junto al Parque Nacional Conguillío', logo: '/media/logo.png' },
  hero: { eyebrow: 'Melipeuco · Región de La Araucanía', title: 'Tu refugio en el bosque, junto al Parque Nacional Conguillío', subtitle: 'Cabañas y domos con tinaja privada, entre araucarias, volcanes y cielos estrellados.', image: '/media/hero-poster.webp' },
  about: { title: 'Sobre mí', host_name: 'Joel', text: 'Soy profesor y vivo en el corazón de la Reserva de la Biósfera “La Araucaria” y del geoparque “Kütralkura”, junto al Parque Nacional Conguillío.', image: '/media/owner.webp' },
  location: { title: 'Cómo llegar', text: '', map_query: 'Cabañas Conguillio, Melipeuco' },
  social: { instagram: 'https://www.instagram.com/cabanasconguillio/', facebook: 'https://www.facebook.com/cabanasconguillio' },
};

module.exports = { cabins: CABINS, extras: EXTRAS, settings: SETTINGS, content: CONTENT };
