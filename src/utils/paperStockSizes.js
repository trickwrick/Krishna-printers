const STORAGE_KEY = 'paperStockSizes';

export const rememberPaperSizes = (id, coverPaperSize, innerPaperSize) => {
  if (!id) return;
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const cache = raw ? JSON.parse(raw) : {};
    cache[id] = {
      coverPaperSize: coverPaperSize || '',
      innerPaperSize: innerPaperSize || '',
    };
    if (typeof window !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cache));
    }
  } catch (e) {
    console.warn('Could not save paper sizes cache:', e);
  }
};

export const mergePaperSizes = (stocks = []) => {
  if (!Array.isArray(stocks)) return [];
  try {
    const raw = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
    const cache = raw ? JSON.parse(raw) : {};
    return stocks.map((stock) => ({
      ...stock,
      coverPaperSize: stock?.coverPaperSize || cache[stock?._id]?.coverPaperSize || '',
      innerPaperSize: stock?.innerPaperSize || cache[stock?._id]?.innerPaperSize || '',
    }));
  } catch (e) {
    console.warn('Could not read paper sizes cache:', e);
    return stocks;
  }
};
