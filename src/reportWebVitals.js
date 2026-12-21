/**
 * Measures Core Web Vitals (CLS, FID, FCP, LCP, TTFB) and reports metrics to the provided callback.
 * @param {Function} [onPerfEntry] - Callback invoked with each web-vitals metric entry.
 */
const reportWebVitals = onPerfEntry => {
  if (onPerfEntry && onPerfEntry instanceof Function) {
    import('web-vitals').then(({ getCLS, getFID, getFCP, getLCP, getTTFB }) => {
      getCLS(onPerfEntry);
      getFID(onPerfEntry);
      getFCP(onPerfEntry);
      getLCP(onPerfEntry);
      getTTFB(onPerfEntry);
    });
  }
};

export default reportWebVitals;
