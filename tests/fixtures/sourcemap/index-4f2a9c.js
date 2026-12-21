"use strict";(()=>{function n(e){if(e.qty<0)throw new RangeError(`Negative quantity for ${e.name}`);return e.price*e.qty}function c(e){return e.reduce((t,r)=>t+n(r),0)}function o(e){return{total:c(e),currency:"EUR"}}o([{name:"Tea",price:4,qty:2},{name:"Cups",price:9,qty:-1}]);})();
//# sourceMappingURL=index-4f2a9c.js.map
