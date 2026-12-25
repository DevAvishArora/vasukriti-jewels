const Product = require('../models/Product');
const Category = require('../models/Category');
const logger = require('../utils/logger');
const mongoose = require('mongoose');
const { setPublicCacheHeaders } = require('../middleware/cache.middleware');
const { isPanelUser } = require('../middleware/auth.middleware');
const { escapeRegex, parsePagination } = require('../utils/queryHelpers');
const { pickFields } = require('../utils/bodyFields');

const MAX_CATEGORY_FILTERS = 20;
const PRODUCT_SORTS = new Set([
  'createdAt', '-createdAt', 'price', '-price', 'name', '-name', 'rating.average', '-rating.average',
]);

/** Fields a public product list leaves out: only the product page shows them. */
const LIST_OMITTED_FIELDS = '-description -specifications -precautions -reviews';

/**
 * What a product sells for, as a MongoDB expression: its price less its discount (the model's
 * finalPrice virtual, and what an order charges). The shop's price filters and price sorts use
 * it, so a discounted piece is found and ordered by the price the shopper sees.
 */
const SALE_PRICE = {
  $cond: [
    { $gt: ['$discount', 0] },
    { $subtract: ['$price', { $divide: [{ $multiply: ['$price', '$discount'] }, 100] }] },
    '$price',
  ],
};

/**
 * Turns ?category= into category ids. Accepts one value or a comma-separated list
 * (the shop sends id1,id2), as ObjectIds or category slugs.
 * @returns {Promise<mongoose.Types.ObjectId[]>} empty when nothing matches, which matches no product
 */
const resolveCategoryFilter = async (category) => {
  const values = (Array.isArray(category) ? category : [category])
    .flatMap((value) => (typeof value === 'string' ? value.split(',') : []))
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, MAX_CATEGORY_FILTERS);

  const ids = values.filter((value) => mongoose.isValidObjectId(value)).map((id) => new mongoose.Types.ObjectId(id));
  const slugs = values.filter((value) => !mongoose.isValidObjectId(value)).map((slug) => slug.toLowerCase());
  if (slugs.length > 0) {
    const categories = await Category.find({ slug: { $in: slugs } }).select('_id').lean();
    ids.push(...categories.map((cat) => cat._id));
  }
  return ids;
};

/** True when an admin-panel user asked to include inactive (soft-deleted) records. */
const wantsInactive = (req) => req.query.includeInactive === 'true' && isPanelUser(req.user);

/** One page of products in a stored field's order, with their category's name and slug. */
const listQuery = (query, sort, { skip, limit, omitLongFields }) => {
  const find = Product.find(query);
  if (omitLongFields) find.select(LIST_OMITTED_FIELDS);
  return find
    .populate('category', 'name slug')
    .sort(PRODUCT_SORTS.has(sort) ? sort : '-createdAt')
    .limit(limit)
    .skip(skip)
    .lean();
};

/**
 * One page of products by the price they sell for (SALE_PRICE), cheapest first for 1. The same
 * answer as listQuery: lean documents, the category as { _id, name, slug } or null when its
 * category was deleted, and the long fields left out for the public.
 */
const listBySalePrice = (query, direction, { skip, limit, omitLongFields }) =>
  Product.aggregate([
    { $match: query },
    { $addFields: { salePriceForSort: SALE_PRICE } },
    { $sort: { salePriceForSort: direction, _id: 1 } },
    { $skip: skip },
    { $limit: limit },
    { $lookup: { from: Category.collection.name, localField: 'category', foreignField: '_id', as: 'categoryDoc' } },
    {
      $set: {
        category: {
          $let: {
            vars: { found: { $first: '$categoryDoc' } },
            in: { $cond: [{ $ifNull: ['$$found', false] }, { _id: '$$found._id', name: '$$found.name', slug: '$$found.slug' }, null] },
          },
        },
      },
    },
    {
      $project: {
        salePriceForSort: 0,
        categoryDoc: 0,
        ...(omitLongFields ? { description: 0, specifications: 0, precautions: 0, reviews: 0 } : {}),
      },
    },
  ]);

// @desc    Get all products with filtering, sorting, and pagination
// @route   GET /api/products
// @access  Public
const getProducts = async (req, res, next) => {
  try {
    const { category, minPrice, maxPrice, material, sort = '-createdAt', search } = req.query;
    const { page, limit, skip } = parsePagination(req.query, { defaultLimit: 12 });

    // Build query: admins may ask for inactive products too (?includeInactive=true)
    const query = wantsInactive(req) ? {} : { isActive: true };

    // Category filter
    if (category) {
      query.category = { $in: await resolveCategoryFilter(category) };
    }

    // Price range filter, on the price after any discount
    if (minPrice || maxPrice) {
      const bounds = [];
      if (minPrice) bounds.push({ $gte: [SALE_PRICE, Number(minPrice)] });
      if (maxPrice) bounds.push({ $lte: [SALE_PRICE, Number(maxPrice)] });
      query.$expr = { $and: bounds };
    }

    // Material filter (the schema field is `materials`, free text)
    const materialPattern = escapeRegex(material);
    if (materialPattern) {
      query.materials = { $regex: materialPattern, $options: 'i' };
    }

    // Merchandising flags the admin sets (?isTrending=true): only the literal string 'true' filters
    for (const flag of ['isFeatured', 'isTrending', 'isNewArrival']) {
      if (req.query[flag] === 'true') query[flag] = true;
    }

    // Search by name or description (escaped: user text is matched literally)
    const pattern = escapeRegex(search);
    if (pattern) {
      query.$or = [
        { name: { $regex: pattern, $options: 'i' } },
        { description: { $regex: pattern, $options: 'i' } },
      ];
    }

    // The page and the total, read in parallel. A list sends what a product card, the cart and
    // the wishlist use; the long text fields only matter on the product page (and in the admin
    // panel, which gets everything)
    const omitLongFields = !isPanelUser(req.user);
    const byPrice = sort === 'price' || sort === '-price';
    const [products, count] = await Promise.all([
      byPrice ? listBySalePrice(query, sort === 'price' ? 1 : -1, { skip, limit, omitLongFields }) : listQuery(query, sort, { skip, limit, omitLongFields }),
      Product.countDocuments(query),
    ]);

    // Cache for 5 minutes
    setPublicCacheHeaders(req, res, 300);
    
    res.status(200).json({
      success: true,
      data: {
        products,
        pagination: {
          currentPage: page,
          totalPages: Math.ceil(count / limit),
          totalProducts: count,
          // `total` is what the shop page reads; totalProducts stays for existing callers
          total: count,
          limit,
        },
      },
    });
  } catch (error) {
    next(error);
  }
};

/** How many products one GET /products/bag/current may ask about (a bag rarely holds more than a few). */
const MAX_CURRENT_IDS = 50;

// @desc    The current price and stock of the products in a shopper's bag
// @route   GET /api/products/bag/current?ids=<id>,<id>
// @access  Public
// The bag is kept in the browser with the product as it was when added; the shop asks here for
// what each one costs and how many are left now. Never cached: a price or stock change must show
// at once. Products no longer on sale (inactive or deleted) are left out of the answer.
const getCurrentProducts = async (req, res, next) => {
  try {
    const ids = [...new Set(String(req.query.ids || '').split(','))]
      .map((id) => id.trim())
      .filter((id) => mongoose.isValidObjectId(id))
      .slice(0, MAX_CURRENT_IDS);
    const products = ids.length
      ? await Product.find({ _id: { $in: ids }, isActive: true })
          .select('name slug price discount stock images category sku isActive')
          .populate('category', 'name slug')
          .lean()
      : [];
    res.set('Cache-Control', 'no-store');
    res.status(200).json({ success: true, data: { products } });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single product by slug or id
// @route   GET /api/products/:slugOrId
// @access  Public
const getProduct = async (req, res, next) => {
  try {
    // Get param from either slug or id route parameter
    const param = req.params.slug || req.params.id;

    let product;

    // If param is a valid MongoDB ObjectId, fetch by id, otherwise treat as slug
    if (mongoose.Types.ObjectId.isValid(param)) {
      product = await Product.findById(param)
        .populate('category', 'name slug')
        .lean();
    } else {
      product = await Product.findOne({ slug: param })
        .populate('category', 'name slug')
        .lean();
    }

    // Inactive (soft-deleted) products exist only for the admin panel
    if (!product || (!product.isActive && !isPanelUser(req.user))) {
      res.status(404);
      throw new Error('Product not found');
    }

    // Add cache header
    setPublicCacheHeaders(req, res, 300);
    
    res.status(200).json({
      success: true,
      data: { product },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create new product
// @route   POST /api/products
// @access  Private/Admin
const createProduct = async (req, res, next) => {
  try {
    const {
      name,
      description,
      price,
      discount,
      category,
      materials,
      weight,
      dimensions,
      stock,
      stockQuantity,
      sku,
      images,
      model3D,
      tags,
      specifications,
      precautions,
    } = req.body;

    // Normalize stock field (accept both 'stock' and 'stockQuantity')
    const stockValue = stock !== undefined ? stock : stockQuantity;

    // Create product
    // Only schema fields: the old material/purity/variants/discountPrice keys were dropped silently anyway
    const product = await Product.create({
      name,
      description,
      price,
      discount,
      category,
      materials,
      weight,
      dimensions,
      stock: stockValue,
      sku,
      images,
      model3D,
      tags,
      specifications,
      precautions,
    });

    logger.info(`Product created: ${product.name} by admin ${req.user.id}`);

    res.status(201).json({
      success: true,
      message: 'Product created successfully',
      data: { product },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update product
// @route   PUT /api/products/:id
// @access  Private/Admin
/**
 * The product fields an edit may set. Everything else in the body is ignored: ids, timestamps,
 * the slug, and the rating and review list, which come only from approved reviews
 * (Review.calcAverageRating). Operator and dotted keys are refused earlier (rejectOperatorKeys).
 */
const EDITABLE_PRODUCT_FIELDS = Object.freeze([
  'name',
  'description',
  'shortDescription',
  'category',
  'subCategory',
  'price',
  'comparePrice',
  'discount',
  'sku',
  'stock',
  'lowStockThreshold',
  'images',
  'model3D',
  'specifications',
  'materials',
  'precautions',
  'weight',
  'dimensions',
  'tags',
  'isFeatured',
  'isTrending',
  'isNewArrival',
  'metaTitle',
  'metaDescription',
  'metaKeywords',
  'isActive',
]);

const updateProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      res.status(404);
      throw new Error('Product not found');
    }

    const updateData = pickFields(req.body, EDITABLE_PRODUCT_FIELDS);
    // Accept both 'stock' and the older 'stockQuantity'
    if (updateData.stock === undefined && req.body.stockQuantity !== undefined) {
      updateData.stock = req.body.stockQuantity;
    }

    // Re-activating a deleted product: deleteProduct renamed its SKU (SKU_DELETED_<time>) to free
    // it, so give the original back, unless another product has taken it since
    const reactivating = !product.isActive && (updateData.isActive === true || updateData.isActive === 'true');
    if (reactivating && updateData.sku === undefined) {
      const originalSku = product.sku.replace(/_DELETED_.*$/i, '');
      if (originalSku !== product.sku) {
        if (await Product.exists({ sku: originalSku, _id: { $ne: product._id } })) {
          res.status(409);
          throw new Error(`SKU ${originalSku} is now used by another product. Give this product a new SKU to re-activate it.`);
        }
        updateData.sku = originalSku;
      }
    }

    // Update fields
    const updatedProduct = await Product.findByIdAndUpdate(
      req.params.id,
      { $set: updateData },
      {
        returnDocument: 'after',
        runValidators: true,
      }
    ).populate('category', 'name slug');

    logger.info(`Product updated: ${updatedProduct.name} by admin ${req.user.id}`);

    res.status(200).json({
      success: true,
      message: 'Product updated successfully',
      data: { product: updatedProduct },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Delete product
// @route   DELETE /api/products/:id
// @access  Private/Admin
const deleteProduct = async (req, res, next) => {
  try {
    const product = await Product.findById(req.params.id);

    if (!product) {
      res.status(404);
      throw new Error('Product not found');
    }

    // Soft delete by setting isActive to false and modifying SKU to avoid conflicts
    product.isActive = false;
    // Append timestamp to SKU to free it up for reuse
    if (!product.sku.includes('_DELETED_')) {
      product.sku = `${product.sku}_DELETED_${Date.now()}`;
    }
    await product.save();

    logger.info(`Product deleted: ${product.name} by admin ${req.user.id}`);

    res.status(200).json({
      success: true,
      message: 'Product deleted successfully',
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get featured products
// @route   GET /api/products/featured
// @access  Public
const getFeaturedProducts = async (req, res, next) => {
  try {
    const products = await Product.find({ 
      isActive: true, 
      isFeatured: true 
    })
      .select('name slug price images category sku material isFeatured')
      .populate('category', 'name slug')
      .limit(8)
      .sort('-createdAt')
      .lean();

    setPublicCacheHeaders(req, res, 300);
    
    res.status(200).json({
      success: true,
      data: { products },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get new arrivals
// @route   GET /api/products/new-arrivals
// @access  Public
const getNewArrivals = async (req, res, next) => {
  try {
    const products = await Product.find({ isActive: true })
      .select('name slug price images category sku material createdAt')
      .populate('category', 'name slug')
      .sort('-createdAt')
      .limit(12)
      .lean();

    setPublicCacheHeaders(req, res, 300);
    
    res.status(200).json({
      success: true,
      data: { products },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get best sellers
// @route   GET /api/products/best-sellers
// @access  Public
const getBestSellers = async (req, res, next) => {
  try {
    const products = await Product.find({ isActive: true })
      .select('name slug price images category sku material soldCount')
      .populate('category', 'name slug')
      .sort('-soldCount')
      .limit(12)
      .lean();

    setPublicCacheHeaders(req, res, 300);
    
    res.status(200).json({
      success: true,
      data: { products },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update product stock
// @route   PATCH /api/products/:id/stock
// @access  Private/Admin
const updateStock = async (req, res, next) => {
  try {
    const { stockQuantity } = req.body;

    const product = await Product.findById(req.params.id);

    if (!product) {
      res.status(404);
      throw new Error('Product not found');
    }

    product.stock = stockQuantity;
    await product.save();

    res.status(200).json({
      success: true,
      message: 'Stock updated successfully',
      data: { product },
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Search products with autocomplete
// @route   GET /api/products/search/autocomplete
// @access  Public
async function searchProducts(req, res, next) {
  try {
    const { q, autocomplete = false } = req.query;
    const { limit } = parsePagination(req.query, { defaultLimit: 10, maxLimit: 50 });

    if (typeof q !== 'string' || q.trim().length < 2) {
      return res.status(200).json({
        success: true,
        data: {
          products: [],
          suggestions: [],
        },
      });
    }

    const searchTerm = q.trim().slice(0, 100);
    // Escaped: '(' or '((' is matched literally instead of failing or burning CPU
    const searchRegex = new RegExp(escapeRegex(searchTerm), 'i');

    // Build search query
    const query = {
      isActive: true,
      $or: [
        { name: searchRegex },
        { description: searchRegex },
        { tags: searchRegex },
      ],
    };

    // For autocomplete, return minimal data
    if (autocomplete === 'true') {
      const products = await Product.find(query)
        .select('name slug image price category')
        .populate('category', 'name')
        .limit(limit)
        .sort({ popularity: -1, createdAt: -1 })
        .lean();

      // Extract unique product name suggestions
      const suggestions = products
        .map(p => p.name)
        .filter((name, index, self) => self.indexOf(name) === index)
        .slice(0, 5);

      return res.status(200).json({
        success: true,
        data: {
          products,
          suggestions,
          count: products.length,
        },
      });
    }

    // For full search results
    const products = await Product.find(query)
      .populate('category', 'name slug')
      .limit(limit)
      .sort({ popularity: -1, createdAt: -1 })
      .lean();

    const count = await Product.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        products,
        count,
        searchTerm,
      },
    });
  } catch (error) {
    next(error);
  }
}

// @desc    Bulk upload products from CSV data
// @route   POST /api/products/bulk-upload
// @access  Private/Admin
const bulkUploadProducts = async (req, res, next) => {
  try {
    const { products } = req.body;

    if (!products || !Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Please provide an array of products',
      });
    }

    const results = {
      success: [],
      errors: [],
      total: products.length,
    };

    // Get all categories for validation
    const categories = await Category.find({ isActive: true });
    const categoryMap = new Map();
    categories.forEach(cat => {
      categoryMap.set(cat.name.toLowerCase(), cat._id.toString());
      categoryMap.set(cat.slug, cat._id.toString());
    });

    // Process each product
    for (let i = 0; i < products.length; i++) {
      const productData = products[i];
      const rowNumber = i + 2; // +2 for header row and 0-index

      try {
        // Validate required fields
        const errors = [];
        if (!productData.name || productData.name.trim() === '') {
          errors.push('Name is required');
        }
        if (!productData.price || isNaN(productData.price) || productData.price <= 0) {
          errors.push('Valid price is required');
        }
        if (!productData.sku || productData.sku.trim() === '') {
          errors.push('SKU is required');
        }
        if (!productData.category || productData.category.trim() === '') {
          errors.push('Category is required');
        }

        if (errors.length > 0) {
          results.errors.push({
            row: rowNumber,
            name: productData.name || 'N/A',
            errors: errors,
          });
          continue;
        }

        // Find category
        const categoryKey = productData.category.toLowerCase().trim();
        const categoryId = categoryMap.get(categoryKey);
        
        if (!categoryId) {
          results.errors.push({
            row: rowNumber,
            name: productData.name,
            errors: [`Category "${productData.category}" not found`],
          });
          continue;
        }

        // Check for duplicate SKU (only among active products)
        const existingProduct = await Product.findOne({ 
          sku: productData.sku.trim().toUpperCase(),
          isActive: true
        });
        
        if (existingProduct) {
          results.errors.push({
            row: rowNumber,
            name: productData.name,
            errors: [`SKU "${productData.sku}" already exists in active products`],
          });
          continue;
        }

        // Prepare product data
        const newProduct = {
          name: productData.name.trim(),
          description: productData.description || productData.name,
          shortDescription: productData.shortDescription || '',
          price: parseFloat(productData.price),
          comparePrice: productData.comparePrice ? parseFloat(productData.comparePrice) : 0,
          discount: productData.discount ? parseFloat(productData.discount) : 0,
          sku: productData.sku.trim().toUpperCase(),
          stock: productData.stock ? parseInt(productData.stock) : 0,
          lowStockThreshold: productData.lowStockThreshold ? parseInt(productData.lowStockThreshold) : 10,
          category: categoryId,
          subCategory: productData.subCategory || '',
          weight: productData.weight ? parseFloat(productData.weight) : undefined,
          // materials is one text field; the CSV lists several separated by '|'
          materials: productData.materials
            ? String(productData.materials).split('|').map((m) => m.trim()).filter(Boolean).join(', ')
            : undefined,
          tags: productData.tags ? productData.tags.split('|').map(t => t.trim()) : [],
          isFeatured: productData.isFeatured === 'true' || productData.isFeatured === '1',
          isTrending: productData.isTrending === 'true' || productData.isTrending === '1',
          isNewArrival: productData.isNewArrival === 'true' || productData.isNewArrival === '1',
          isActive: productData.isActive !== 'false' && productData.isActive !== '0',
          metaTitle: productData.metaTitle || productData.name,
          metaDescription: productData.metaDescription || productData.description,
          metaKeywords: productData.metaKeywords ? productData.metaKeywords.split('|').map(k => k.trim()) : [],
        };

        // Add images if provided (URLs)
        if (productData.imageUrl) {
          const imageUrls = productData.imageUrl.split('|').map(url => url.trim());
          newProduct.images = imageUrls.map((url, index) => ({
            url: url,
            alt: productData.name,
            isPrimary: index === 0,
          }));
        }

        // Add specifications if provided
        if (productData.specifications) {
          const specs = productData.specifications.split('|').map(spec => {
            const [label, value] = spec.split(':').map(s => s.trim());
            return label && value ? { label, value } : null;
          }).filter(Boolean);
          newProduct.specifications = specs;
        }

        // Create product
        const product = await Product.create(newProduct);
        
        results.success.push({
          row: rowNumber,
          name: product.name,
          sku: product.sku,
          id: product._id,
        });

      } catch (error) {
        results.errors.push({
          row: rowNumber,
          name: productData.name || 'N/A',
          errors: [error.message || 'Unknown error occurred'],
        });
      }
    }

    res.status(200).json({
      success: true,
      message: `Processed ${results.total} products. Success: ${results.success.length}, Errors: ${results.errors.length}`,
      data: results,
    });

  } catch (error) {
    logger.error('Error in bulk upload:', error);
    next(error);
  }
};

// @desc    Cleanup deleted products SKUs
// @route   POST /api/products/cleanup-deleted
// @access  Private/Admin
const cleanupDeletedProducts = async (req, res, next) => {
  try {
    // Find all deleted products with original SKUs
    const deletedProducts = await Product.find({ 
      isActive: false,
      sku: { $not: /(_DELETED_|_deleted_)/ }
    });

    let updated = 0;
    for (const product of deletedProducts) {
      product.sku = `${product.sku}_DELETED_${Date.now()}_${product._id}`;
      await product.save();
      updated++;
    }

    res.status(200).json({
      success: true,
      message: `Cleaned up ${updated} deleted products`,
      data: { updated }
    });
  } catch (error) {
    logger.error('Error cleaning up deleted products:', error);
    next(error);
  }
};

module.exports = {
  getProducts,
  getProduct,
  getCurrentProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  getFeaturedProducts,
  getNewArrivals,
  getBestSellers,
  updateStock,
  searchProducts,
  bulkUploadProducts,
  cleanupDeletedProducts,
};
