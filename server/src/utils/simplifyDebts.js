// balances: [{ userId, name, net }] where positive = should receive, negative = owes.
export function simplifyDebts(balances) {
  const creditors=balances.filter(x=>Number(x.net)>0.009).map(x=>({...x,net:Number(x.net)})).sort((a,b)=>b.net-a.net);
  const debtors=balances.filter(x=>Number(x.net)<-0.009).map(x=>({...x,net:-Number(x.net)})).sort((a,b)=>b.net-a.net);
  const transfers=[]; let i=0,j=0;
  while(i<debtors.length && j<creditors.length){
    const amount=Math.min(debtors[i].net,creditors[j].net);
    transfers.push({from:debtors[i].name,to:creditors[j].name,amount:Number(amount.toFixed(2))});
    debtors[i].net-=amount; creditors[j].net-=amount;
    if(debtors[i].net<0.01)i++; if(creditors[j].net<0.01)j++;
  }
  return transfers;
}
