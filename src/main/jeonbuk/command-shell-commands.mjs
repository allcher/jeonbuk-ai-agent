import { bool, data, date, file, here, none, num } from './command-shell-kinds.mjs'
import { aliases } from './command-shell-writes.mjs'

// For each command: which arguments are places, the order of bare ones, other values, and switches.
const words = (text) => (text ? text.split(' ') : [])
const cmd = (path, order, value, flags, result = data) => ({
  path: words(path),
  order: words(order),
  value: words(value),
  flags: words(flags),
  result
})
const spots = 'path literalpath'
// '-la' comes from another shell. This one stops at it with an error.
const listing = 'la al lah recurse force name file directory hidden readonly system'
export const commands = {
  'get-childitem': cmd(
    spots,
    'path filter',
    'filter include exclude depth attributes',
    listing,
    file
  ),
  'get-item': cmd(spots, 'path', 'filter include exclude', 'force', file),
  'get-content': cmd(
    spots,
    'path',
    'totalcount first head tail last encoding readcount delimiter',
    'raw wait force'
  ),
  'set-content': cmd(spots, 'path value', 'value encoding', 'force nonewline passthru', none),
  'add-content': cmd(spots, 'path value', 'value encoding', 'force nonewline passthru', none),
  'out-file': cmd(
    'filepath literalpath',
    'filepath encoding',
    'encoding width inputobject',
    'append force noclobber nonewline',
    none
  ),
  'tee-object': cmd('filepath literalpath', 'filepath', 'inputobject', 'append'),
  'import-csv': cmd(spots, 'path delimiter', 'delimiter encoding header', 'useculture'),
  'export-csv': cmd(
    spots,
    'path delimiter',
    'delimiter encoding inputobject',
    'notypeinformation append force noclobber useculture',
    none
  ),
  'new-item': cmd('path', 'path', 'itemtype type value', 'force', file),
  mkdir: cmd('path', 'path', '', 'force', file),
  'copy-item': cmd(
    `${spots} destination`,
    'path destination',
    'filter include exclude',
    'recurse force container passthru',
    none
  ),
  'move-item': cmd(
    `${spots} destination`,
    'path destination',
    'filter include exclude',
    'force passthru',
    none
  ),
  'rename-item': cmd(spots, 'path newname', 'newname', 'force passthru', none),
  'compress-archive': cmd(
    `${spots} destinationpath`,
    'path destinationpath',
    'compressionlevel',
    'update force',
    none
  ),
  'expand-archive': cmd(`${spots} destinationpath`, 'path destinationpath', '', 'force', none),
  'test-path': cmd(spots, 'path', 'pathtype', 'isvalid', bool),
  'resolve-path': cmd(spots, 'path', '', 'relative', data),
  'get-filehash': cmd(spots, 'path algorithm', 'algorithm', ''),
  'select-string': cmd(
    spots,
    'pattern path',
    'pattern encoding context include exclude inputobject',
    'simplematch casesensitive quiet list allmatches notmatch'
  ),
  'set-location': cmd(spots, 'path', '', '', none),
  'push-location': cmd(spots, 'path', '', '', none),
  'pop-location': cmd('', '', '', '', none),
  'get-location': cmd('', '', '', '', here),
  'get-date': cmd('', 'date', 'date format uformat year month day hour minute second', '', date),
  'get-random': cmd('', 'maximum', 'maximum minimum count inputobject setseed', '', num),
  'new-timespan': cmd('', 'start end', 'start end days hours minutes seconds', ''),
  'start-sleep': cmd('', 'seconds', 'seconds milliseconds', '', none),
  'write-output': cmd('', '*', 'inputobject', 'noenumerate'),
  'write-host': cmd('', '*', 'object foregroundcolor backgroundcolor separator', 'nonewline', none),
  'write-warning': cmd('', '*', 'message', '', none),
  'write-error': cmd('', '*', 'message', '', none),
  'out-null': cmd('', '', 'inputobject', '', none),
  'out-host': cmd('', '', 'inputobject', 'paging', none),
  'out-string': cmd('', '', 'width inputobject', 'stream'),
  'format-table': cmd('', '*', 'property groupby', 'autosize wrap hidetableheaders force'),
  'format-list': cmd('', '*', 'property groupby', 'force'),
  'format-wide': cmd('', '*', 'property column', 'autosize force'),
  'sort-object': cmd('', '*', 'property culture', 'descending unique casesensitive'),
  'group-object': cmd('', '*', 'property', 'noelement ashashtable asstring casesensitive'),
  'measure-object': cmd(
    '',
    '*',
    'property',
    'sum average maximum minimum line word character ignorewhitespace'
  ),
  'select-object': cmd(
    '',
    '*',
    'property expandproperty excludeproperty first last skip index',
    'unique wait'
  ),
  'where-object': cmd(
    '',
    '*',
    'property value filterscript eq ne gt ge lt le like notlike match notmatch contains notcontains in notin',
    'not'
  ),
  'foreach-object': cmd('', '*', 'process begin end membername', ''),
  'compare-object': cmd(
    '',
    'referenceobject differenceobject',
    'referenceobject differenceobject property',
    'includeequal excludedifferent passthru'
  ),
  'get-unique': cmd('', '', 'inputobject', 'asstring'),
  'get-member': cmd('', 'name', 'name membertype inputobject', 'static force'),
  'convertto-json': cmd('', 'inputobject', 'inputobject depth', 'compress'),
  'convertfrom-json': cmd('', 'inputobject', 'inputobject', ''),
  'convertto-csv': cmd('', 'inputobject', 'inputobject delimiter', 'notypeinformation'),
  'convertfrom-csv': cmd('', 'inputobject', 'inputobject delimiter header', ''),
  'convertto-html': cmd('', 'property', 'property head title body inputobject fragment', ''),
  'join-path': cmd('', 'path childpath', 'path childpath', ''),
  'split-path': cmd('', 'path', 'path', 'leaf leafbase extension'),
  'get-command': cmd('', 'name', 'name commandtype', 'all syntax'),
  'get-help': cmd('', 'name', 'name parameter', 'full detailed examples'),
  'clear-host': cmd('', '', '', '', none),
  whoami: cmd('', '', '', ''),
  hostname: cmd('', '', '', '')
}
export const short = {
  ...aliases,
  echo: 'write-output',
  write: 'write-output',
  foreach: 'foreach-object',
  group: 'group-object',
  measure: 'measure-object',
  compare: 'compare-object',
  diff: 'compare-object',
  ft: 'format-table',
  fl: 'format-list',
  fw: 'format-wide',
  sleep: 'start-sleep',
  gl: 'get-location',
  pwd: 'get-location',
  rni: 'rename-item',
  ren: 'rename-item',
  rvpa: 'resolve-path',
  gm: 'get-member',
  gcm: 'get-command',
  help: 'get-help',
  man: 'get-help',
  date: 'get-date',
  random: 'get-random',
  gu: 'get-unique',
  cls: 'clear-host',
  clear: 'clear-host'
}
export const otherNames = { lp: 'literalpath', pspath: 'literalpath', nti: 'notypeinformation' }
// These bring their own checks. Only their written-out words are passed on.
export const programs =
  /^(?:orca|orca\.cmd|python\d*(?:\.\d+)?|py|node|git|cmd|powershell|pwsh|findstr|more|tree|rg|grep|head|tail|wc|robocopy|curl\.exe|wget\.exe|where\.exe|invoke-webrequest|invoke-restmethod|chcp)$/
