import '@testing-library/jest-dom/vitest';
import i18n from '../lib/i18n';

// Ensure deterministic English locale during component tests.
if (i18n.language !== 'en') {
  void i18n.changeLanguage('en');
}
