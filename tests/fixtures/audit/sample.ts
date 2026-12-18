interface User{id:number;name:string}
const users:User[]=[{id:1,name:"Ram"},
  {id:2,name:"Shyam"}]
function find(id:number):User|undefined{
  return users.find(u=>u.id===id)
}
export const total = users
  .map(u=>u.id)
  .reduce((a,b)=>a+b,0)
