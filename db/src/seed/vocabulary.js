/**
 * Vocabulary for fabricated data. Names are combined at random and do not
 * refer to real people. Every email uses the reserved `.test` TLD and
 * addresses use fictional cities and the synthetic region codes from the
 * simulated tax table.
 */
export const FIRST_NAMES = [
  'Avery', 'Blake', 'Casey', 'Dakota', 'Emerson', 'Finley', 'Gray', 'Harper', 'Indigo', 'Jules',
  'Kai', 'Lane', 'Morgan', 'Noel', 'Oakley', 'Parker', 'Quinn', 'Reese', 'Sage', 'Tatum',
  'Umber', 'Vale', 'Wren', 'Xen', 'Yael', 'Zion', 'Rowan', 'Sky', 'Remy', 'Arden',
];

export const LAST_NAMES = [
  'Ashdown', 'Birchfield', 'Coldwater', 'Dunmore', 'Elmstead', 'Fairbrook', 'Glenhaven', 'Hollowell',
  'Ironwood', 'Juniper', 'Kestrel', 'Larkspur', 'Millbrook', 'Northcote', 'Oakhurst', 'Pinecrest',
  'Quarry', 'Redfern', 'Stonebridge', 'Thornbury', 'Underhill', 'Westbrook', 'Yarrow', 'Zephyr',
];

export const CITIES = [
  ['Lumen Falls', 'NR'], ['Harrowgate', 'NR'], ['Port Ember', 'ER'], ['Saltmarsh', 'ER'],
  ['Dunecrest', 'SR'], ['Marigold Bay', 'SR'], ['Cinder Ridge', 'WR'], ['Silverpine', 'WR'],
  ['Midvale', 'CR'], ['Copperton', 'CR'],
];

export const STREETS = ['Alder', 'Beacon', 'Cedar', 'Drift', 'Ember', 'Fern', 'Granite', 'Harbor', 'Juniper', 'Kiln', 'Linden', 'Meadow'];
export const STREET_TYPES = ['Street', 'Avenue', 'Lane', 'Road', 'Way', 'Court'];

export const BRANDS = ['Northwind Goods', 'Tidemark', 'Fernway', 'Kindling & Co', 'Brightloom', 'Ridgeline Outfitters', 'Papercraft Works'];

/**
 * Catalogue taxonomy. Leaf categories carry the nouns and adjectives used to
 * build product names, a price band in minor units and the variant axis.
 */
export const TAXONOMY = [
  {
    slug: 'apparel', name: 'Apparel', children: [
      { slug: 'tops', name: 'Tops', nouns: ['Crew Tee', 'Henley', 'Oxford Shirt', 'Polo', 'Hoodie'], price: [1800, 6500], axis: 'size' },
      { slug: 'outerwear', name: 'Outerwear', nouns: ['Rain Shell', 'Fleece Jacket', 'Puffer Vest', 'Field Coat'], price: [6000, 22000], axis: 'size' },
      { slug: 'accessories', name: 'Accessories', nouns: ['Beanie', 'Canvas Belt', 'Wool Scarf', 'Ball Cap'], price: [1200, 4500], axis: 'color' },
    ],
  },
  {
    slug: 'home', name: 'Home', children: [
      { slug: 'kitchen', name: 'Kitchen', nouns: ['Stoneware Mug', 'Pour-Over Kettle', 'Chef Knife', 'Cutting Board', 'Tea Towel Set'], price: [900, 12000], axis: 'color' },
      { slug: 'decor', name: 'Decor', nouns: ['Linen Throw', 'Ceramic Vase', 'Wall Clock', 'Table Lamp'], price: [2500, 15000], axis: 'color' },
    ],
  },
  {
    slug: 'outdoors', name: 'Outdoors', children: [
      { slug: 'camping', name: 'Camping', nouns: ['Trail Lantern', 'Camp Stool', 'Sleeping Pad', 'Daypack', 'Water Filter'], price: [1500, 18000], axis: 'none' },
      { slug: 'cycling', name: 'Cycling', nouns: ['Bike Light Set', 'Saddle Bag', 'Frame Pump', 'Riding Gloves'], price: [1400, 9000], axis: 'size' },
    ],
  },
  {
    slug: 'stationery', name: 'Stationery', children: [
      { slug: 'notebooks', name: 'Notebooks', nouns: ['Dot Grid Notebook', 'Pocket Journal', 'Sketchbook', 'Planner'], price: [700, 3200], axis: 'color' },
      { slug: 'writing', name: 'Writing', nouns: ['Gel Pen Pack', 'Fountain Pen', 'Mechanical Pencil', 'Brush Marker Set'], price: [500, 8500], axis: 'none' },
    ],
  },
];

export const ADJECTIVES = ['Everyday', 'Heritage', 'Summit', 'Coastal', 'Classic', 'Lightweight', 'Woven', 'Modular', 'Compact', 'Signature', 'Field', 'Studio'];
export const SIZES = ['XS', 'S', 'M', 'L', 'XL'];
export const COLORS = ['Slate', 'Sand', 'Moss', 'Rust', 'Navy', 'Oat'];
