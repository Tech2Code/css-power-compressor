var out = [];
var price = 10
var total = price *
  1 + 2
out.push(total)
var a = 1
var b = a
;[1, 2].forEach(function (x) { out.push(x * b) })
function add(x, y) {
  // add two numbers
  var sum = x + y
  if (sum > 10) {
    out.push('big')
  } else {
    out.push('small')
  }
  return sum
}
out.push(add(3, 4), add(8, 9))
var obj = {
  name: 'Ram',
  greet: function () {
    return 'hi ' + this.name
  },
  get upper() { return this.name.toUpperCase() }
}
out.push(obj.greet(), obj.upper)
var text = `line one
  line two ${price}`
out.push(text)
var re = /a+b/g
out.push('aab ab'.replace(re, '-'))
class Counter {
  constructor() { this.n = 0 }
  inc() {
    this.n++
    return this
  }
}
out.push(new Counter().inc().inc().n)
switch (b) {
  case 1:
    out.push('one')
    break
  default:
    out.push('other')
}
try {
  null.x
} catch (e) {
  out.push('caught')
}
var list = [3, 1, 2]
  .map(function (v) { return v * 2 })
  .sort()
out.push(list.join(','))
outer: for (var i = 0; i < 3; i++) {
  for (var j = 0; j < 3; j++) {
    if (j === 1) continue outer
    out.push(i + ':' + j)
  }
}
var counter = (function () {
  var c = 0
  return function () { return ++c }
})()
counter()
out.push(counter())
var s = 'a'
  + 'b'
  + 'c'
out.push(s)
