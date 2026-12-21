import _ from 'lodash';
import { Router } from 'express';
import { parseObjectId } from '../lib/ids.js';

const PUBLIC_FIELDS = ['sku', 'name', 'brand', 'packSize', 'wholesalePriceMinor', 'available'];

export function catalogRoutes({ db }) {
  const router = Router();

  router.get('/catalog/assortment', async (req, res, next) => {
    try {
      const partner = await db.partners.findOne({ _id: parseObjectId(req.partner.partnerId, 'partner id') }, { projection: { assortment: 1 } });
      const items = _.get(partner, 'assortment.items', []);
      const grouped = _.groupBy(items.map((item) => _.pick(item, PUBLIC_FIELDS)), 'brand');
      res.json({ brands: _.sortBy(Object.keys(grouped)), items: grouped });
    } catch (error) {
      next(error);
    }
  });

  return router;
}
