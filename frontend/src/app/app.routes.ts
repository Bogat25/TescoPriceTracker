import { Routes } from '@angular/router';
import { Home } from './home/home';
import { authGuard } from './auth/auth.guard';

export const routes: Routes = [
  {
    path: '',
    component: Home,
    title: 'Price Tracker: Hungarian grocery prices, price history and alerts',
    data: {
      hu: { title: 'Price Tracker: élelmiszerárak, ártörténet és árfigyelés', description: 'Hasonlítsd össze a magyar áruházak élelmiszerárait, kövesd az ártörténetet és az akciókat, és állíts be ingyenes árcsökkenés-értesítőt.' },
      description: 'Compare grocery prices across Hungarian stores, follow price history and promotions, explore shopping analytics, and create free price-drop alerts.',
    },
  },
  {
    path: 'extension',
    loadComponent: () => import('./extension/extension').then(m => m.ExtensionPage),
    title: 'Tesco browser extension | Price Tracker',
    data: {
      hu: { title: 'Tesco böngészőbővítmény | Price Tracker', description: 'Kövesd a normál és Clubcard árak változását közvetlenül a Tesco termékoldalain.' },
      description: 'See regular and Clubcard price history directly on Tesco Hungary product pages.',
    },
  },
  {
    path: 'deals',
    loadComponent: () => import('./deals/deals').then(m => m.Deals),
    title: 'Biggest Tesco and Auchan grocery deals | Price Tracker',
    data: {
      hu: { title: 'A legnagyobb Tesco és Auchan akciók | Price Tracker', description: 'Nézd meg a legnagyobb élelmiszer-akciókat a Tescóban és az Auchanban. Rendezd az ajánlatokat kedvezmény vagy megtakarítás szerint.' },
      description: 'Find the biggest grocery discounts at Tesco and Auchan in Hungary. Compare regular, promotional and loyalty prices and sort by savings.',
    },
  },
  {
    path: 'search',
    loadComponent: () => import('./search/search').then(m => m.Search),
    title: 'Search Products | Price Tracker',
    data: {
      hu: { title: 'Termékkeresés | Price Tracker', description: 'Keress több magyar áruház követett termékei között, és nyisd meg az ártörténetet, az akciókat és az árelemzést.' },
      description: 'Search tracked products from several Hungarian stores and open detailed price histories, promotions and price analytics.',
    },
  },
  {
    path: 'products',
    loadComponent: () => import('./products-list/products-list').then(m => m.ProductsList),
    title: 'Product Prices and History | Price Tracker',
    data: {
      hu: { title: 'Termékárak és ártörténet | Price Tracker', description: 'Böngészd a követett termékeket: aktuális ár áruházanként, kedvezmények, kategóriák és ártörténet.' },
      description: 'Browse tracked products with each store\u2019s current price, discounts, categories and historical price data.',
    },
  },
  {
    path: 'categories',
    loadComponent: () => import('./categories/categories-page').then(m => m.CategoriesPage),
    title: 'Product categories | Price Tracker',
    data: {
      hu: { title: 'Termékkategóriák | Price Tracker', description: 'Böngészd a követett termékeket kategóriák szerint, és hasonlítsd össze az árakat, akciókat és ártörténetet áruházanként.' },
      description: 'Browse tracked products by category and compare prices, promotions and price history across stores.',
    },
  },
  {
    // ProductsList sets the category's own title once it knows the category.
    path: 'categories/:group/:department',
    loadComponent: () => import('./products-list/products-list').then(m => m.ProductsList),
    title: 'Category prices | Price Tracker',
    data: {
      hu: { title: 'Kategória árai | Price Tracker', description: 'A kategória termékei: árak, akciók és ártörténet áruházanként.' },
      description: 'The products in this category, with prices, promotions and price history in every store.',
    },
  },
  {
    path: 'products/:tpnc',
    loadComponent: () => import('./product-detail/product-detail').then(m => m.ProductDetail),
    title: 'Product Price History | Price Tracker',
    data: {
      hu: { title: 'Termék ártörténete | Price Tracker', description: 'A termék ára minden áruházban, ártörténete, akciói, ártrendjei és vásárlási elemzése.' },
      description: 'View this product\u2019s price in every store, its price history, promotions, trends and shopping analytics.',
    },
  },
  {
    path: 'p/:groupId',
    loadComponent: () => import('./compare/compare-page').then(m => m.ComparePage),
    title: 'Price comparison',
    data: {
      hu: { title: 'Árösszehasonlítás | Price Tracker', description: 'Hasonlítsd össze a termék aktuális árát, akcióit, hűségkártyás árát és ártörténetét az áruházak között.' },
      description: 'Compare the current price, promotions, card prices and price history of this product across stores.',
    },
  },
  {
    path: 'o/:ref',
    loadComponent: () => import('./compare/compare-page').then(m => m.ComparePage),
    title: 'Product price history',
    data: {
      hu: { title: 'Termék ártörténete | Price Tracker', description: 'A termék aktuális ára, akciói és ártörténete.' },
      description: 'Current price, promotions and price history of this product.',
    },
  },
  {
    path: 'alerts',
    loadComponent: () => import('./alerts/alerts').then(m => m.Alerts),
    canActivate: [authGuard],
    title: 'My Price Alerts | Price Tracker',
    data: { hu: { title: 'Árfigyelőim | Price Tracker' }, robots: 'noindex, nofollow' },
  },
  {
    path: 'statistics',
    loadComponent: () => import('./statistics/statistics').then(m => m.Statistics),
    title: 'Price Statistics and Trends | Price Tracker',
    data: {
      hu: { title: 'Árstatisztikák és trendek | Price Tracker', description: 'Ártrendek, infláció, kedvezmények, árváltozékonyság és vásárlási statisztikák áruházanként.' },
      description: 'Explore price trends, inflation, discounts, volatility and historical shopping statistics across stores.',
    },
  },
  {
    path: 'user-settings',
    loadComponent: () => import('./user-settings/user-settings').then(m => m.UserSettings),
    canActivate: [authGuard],
    title: 'Account Settings | Price Tracker',
    data: { hu: { title: 'Fiókbeállítások | Price Tracker' }, robots: 'noindex, nofollow' },
  },
  {
    path: 'privacy',
    loadComponent: () => import('./privacy-policy/privacy-policy').then(m => m.PrivacyPolicy),
    title: 'Privacy Policy | Price Tracker',
    data: {
      hu: { title: 'Adatvédelmi tájékoztató | Price Tracker', description: 'Hogyan kezeli a Price Tracker a fiók-, használati, árfigyelő- és böngészőbővítmény-adatokat.' },
      description: 'Read how Price Tracker handles account, usage, price-alert and browser extension data.',
    },
  },
  { path: '**', redirectTo: '' },
];
