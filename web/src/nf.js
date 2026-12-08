import { $, chrome } from './shared.js';
import { fumbleSVG } from './fumble.js';

chrome('nf');
$('#who').innerHTML = fumbleSVG(location.pathname, { size: 190, state: 'wrong' });
