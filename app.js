const sb = supabase.createClient(CONFIG.url, CONFIG.key);
const $ = s => document.querySelector(s);
const main = $('#main'), dlg = $('#dlg');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => 'GH₵ ' + Number(n || 0).toFixed(2);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Accra' });
const ROLES = ['admin','manager','cashier','kitchen'];
let me;

// returns data, or shows the error and throws
async function q(p) { const { data, error } = await p; if (error) { alert(error.message); throw error; } return data; }
const can = (...r) => r.includes(me.role);

const table = (heads, rows) => `<div class="scroll"><table><tr>${heads.map(h=>`<th>${h}</th>`).join('')}</tr>${
  rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="${heads.length}">Nothing yet</td></tr>`}</table></div>`;
const cards = list => `<div class="cards">${list.map(([k,v])=>`<div class="card">${k}<b>${v}</b></div>`).join('')}</div>`;
const btn = (act, id, text) => `<button data-act="${act}" data-id="${esc(id)}">${text}</button>`;
function actions(map) { main.querySelectorAll('[data-act]').forEach(b => b.onclick = () => map[b.dataset.act](b.dataset.id)); }

// form popup. fields: [name, label, type, value, options]
function form(title, fields, save) {
  dlg.innerHTML = `<form><h3>${title}</h3>${fields.map(([n,l,t='text',v='',o]) => `<label>${l}${
    t==='select' ? `<select name="${n}">${o.map(([a,b])=>`<option value="${esc(a)}" ${String(a)===String(v)?'selected':''}>${esc(b)}</option>`).join('')}</select>`
    : `<input name="${n}" type="${t}" value="${esc(v)}" ${t==='number'?'step="0.01" min="0"':''}>`}</label>`).join('')}
    <p class="err"></p><button class="primary">Save</button> <button type="button" id="x">Cancel</button></form>`;
  dlg.querySelector('#x').onclick = () => dlg.close();
  dlg.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const b = e.target.querySelector('.primary'); b.disabled = true;
    try { await save(Object.fromEntries(new FormData(e.target))); dlg.close(); show(current); }
    catch (err) { dlg.querySelector('.err').textContent = err.message || 'Could not save'; b.disabled = false; }
  };
  dlg.showModal();
}
async function run(p) { const { data, error } = await p; if (error) throw error; return data; }
async function remove(tableName, id, what) { if (confirm(`Delete this ${what}?`)) { await q(sb.from(tableName).delete().eq('id', id).select().single()); show(current); } }

const pages = {
  Dashboard: ['admin manager', async () => {
    const t = today(), month = t.slice(0,8)+'01';
    const [rows, products] = await Promise.all([q(sb.rpc('business_report',{p_from:month,p_to:t})), q(sb.from('products').select('*').eq('is_active',true))]);
    const d = rows.find(r=>r.day===t) || {}, sum = k => rows.reduce((a,r)=>a+Number(r[k]),0);
    const set = r => cards([['Sales',money(r.sales)],['Orders',r.orders||0],['Expenses',money(r.expenses)],['Estimated profit',money(r.estimated_profit)]]);
    main.innerHTML = `<h3>Today</h3>${set(d)}<h3>This month</h3>${set({sales:sum('sales'),orders:sum('orders'),expenses:sum('expenses'),estimated_profit:sum('estimated_profit')})}
      <p>Profit = sales − expenses − salaries paid.</p><h3>Low stock</h3>${table(['Product','Left'], products.filter(p=>p.track_stock&&p.stock<=p.low_stock_level).map(p=>[esc(p.name),p.stock]))}`;
  }],

  Sales: ['admin manager cashier', async (date = today()) => {
    const [sales, products] = await Promise.all([
      q(sb.from('sales').select('*, sale_items(*)').eq('sale_date',date).is('deleted_at',null).order('created_at',{ascending:false})),
      q(sb.from('products').select('*').order('name'))]);
    main.innerHTML = `<div class="bar"><button class="primary" id="new">+ New sale</button><label>Date<input type="date" id="d" value="${date}"></label></div>
      ${cards([['Total',money(sales.reduce((a,s)=>a+Number(s.total),0))],['Orders',sales.length]])}
      ${table(['Time','Items','Paid by','Total',''], sales.map(s=>[s.created_at.slice(11,16), s.sale_items.map(i=>`${i.quantity} × ${esc(i.product_name)}`).join('<br>'), s.payment_method, money(s.total),
        can('admin','manager') ? btn('edit',s.id,'Edit')+btn('del',s.id,'Delete') : '']))}`;
    $('#d').onchange = e => pages.Sales[1](e.target.value);
    const saleForm = sale => {
      const have = Object.fromEntries((sale?.sale_items||[]).map(i=>[i.product_id,i.quantity]));
      const list = products.filter(p=>p.is_active || have[p.id]);
      if (!list.length) return alert('Add products first.');
      form(sale?'Edit sale':'New sale', [...list.map(p=>[p.id, `${esc(p.name)} — ${money(p.price)}${p.track_stock?` (${p.stock} left)`:''}`,'number',have[p.id]||'']),
        ['pay','Paid by','select',sale?.payment_method||'cash',[['cash','Cash'],['momo','Mobile money'],['card','Card']]]], async v => {
        const items = list.filter(p=>Number(v[p.id])>0).map(p=>{ const n = Number(v[p.id]); if (!Number.isInteger(n)) throw new Error('Use whole numbers'); return {product_id:p.id,quantity:n}; });
        await run(sale ? sb.rpc('edit_sale',{p_sale_id:sale.id,p_items:items,p_payment_method:v.pay}) : sb.rpc('record_sale',{p_items:items,p_payment_method:v.pay}));
      });
      dlg.querySelectorAll('input[type=number]').forEach(i=>i.step=1);
    };
    $('#new').onclick = () => saleForm();
    actions({ edit: id => saleForm(sales.find(s=>s.id===id)),
      del: async id => { if (confirm('Delete this sale? Stock will be returned.')) { await q(sb.rpc('delete_sale',{p_sale_id:id})); pages.Sales[1](date); } } });
  }],

  Products: ['admin manager kitchen', async () => {
    const list = await q(sb.from('products').select('*').order('name')), edit = can('admin','manager');
    main.innerHTML = `${edit?'<div class="bar"><button class="primary" id="new">+ Add product</button></div>':''}
      ${table(['Name','Price','Stock','On sale',''], list.map(p=>[esc(p.name),money(p.price),p.track_stock?p.stock:'—',p.is_active?'Yes':'No',
        (edit?btn('edit',p.id,'Edit'):'')+(can('admin')?btn('del',p.id,'Delete'):'')]))}`;
    const open = (p={}) => form(p.id?'Edit product':'Add product', [['name','Name','text',p.name],['price','Selling price','number',p.price],['cost_price','Cost price','number',p.cost_price??0],
      ['track_stock','Count stock?','select',p.track_stock??true,[[true,'Yes'],[false,'No (made to order)']]],['stock','Quantity in stock','number',p.stock??0],
      ['low_stock_level','Warn when at or below','number',p.low_stock_level??5],['is_active','On sale?','select',p.is_active??true,[[true,'Yes'],[false,'No']]]], async v => {
      if (!v.name.trim() || v.price==='') throw new Error('Name and price are required');
      await run(p.id ? sb.from('products').update(v).eq('id',p.id).select().single() : sb.from('products').insert(v));
    });
    if (edit) $('#new').onclick = () => open();
    actions({ edit: id => open(list.find(p=>p.id===id)), del: id => remove('products',id,'product') });
  }],

  Expenses: ['admin manager cashier', async () => {
    const list = await q(sb.from('expenses').select('*').order('expense_date',{ascending:false}).limit(200)), edit = can('admin','manager');
    main.innerHTML = `<div class="bar"><button class="primary" id="new">+ Add expense</button></div>${table(['Date','What for','Category','Amount',''],
      list.map(e=>[e.expense_date,esc(e.description),esc(e.category),money(e.amount), edit?btn('edit',e.id,'Edit')+btn('del',e.id,'Delete'):'']))}<p>Do not enter salaries here. Use Staff.</p>`;
    const open = (e={}) => form(e.id?'Edit expense':'Add expense', [['expense_date','Date','date',e.expense_date||today()],['description','What for','text',e.description],
      ['category','Category','text',e.category||'general'],['amount','Amount','number',e.amount]], async v => {
      if (!v.description.trim() || !(v.amount>0)) throw new Error('Enter a description and amount');
      await run(e.id ? sb.from('expenses').update(v).eq('id',e.id).select().single() : sb.from('expenses').insert(v));
    });
    $('#new').onclick = () => open();
    actions({ edit: id => open(list.find(e=>e.id===id)), del: id => remove('expenses',id,'expense') });
  }],

  Closing: ['admin manager', async () => {
    const list = await q(sb.from('daily_closings').select('*').order('closing_date',{ascending:false}).limit(60));
    main.innerHTML = `<div class="bar"><label>Date<input type="date" id="d" value="${today()}"></label><button class="primary" id="close">Close day</button></div>
      ${table(['Date','Cash','MoMo','Card','Sales','Expenses','Net'], list.map(c=>[c.closing_date,money(c.cash_sales),money(c.momo_sales),money(c.card_sales),money(c.total_sales),money(c.total_expenses),money(c.net_amount)]))}`;
    $('#close').onclick = async () => { if (confirm('Close (or recalculate) this day?')) { await q(sb.rpc('close_day',{p_date:$('#d').value})); show('Closing'); } };
  }],

  Reports: ['admin manager', async (from = today().slice(0,8)+'01', to = today()) => {
    const rows = await q(sb.rpc('business_report',{p_from:from,p_to:to}));
    const keys = ['sales','orders','expenses','salaries','estimated_profit'], sum = k => rows.reduce((a,r)=>a+Number(r[k]),0);
    main.innerHTML = `<div class="bar"><label>From<input type="date" id="f" value="${from}"></label><label>To<input type="date" id="t" value="${to}"></label><button id="csv">Download CSV</button></div>
      ${cards([['Sales',money(sum('sales'))],['Orders',sum('orders')],['Expenses',money(sum('expenses'))],['Salaries',money(sum('salaries'))],['Estimated profit',money(sum('estimated_profit'))]])}
      ${table(['Day','Sales','Orders','Expenses','Salaries','Profit'], rows.map(r=>[r.day,money(r.sales),r.orders,money(r.expenses),money(r.salaries),money(r.estimated_profit)]))}`;
    $('#f').onchange = $('#t').onchange = () => pages.Reports[1]($('#f').value, $('#t').value);
    $('#csv').onclick = () => { const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([[['day',...keys].join(','), ...rows.map(r=>[r.day,...keys.map(k=>r[k])].join(','))].join('\n')],{type:'text/csv'}));
      a.download = `report ${from} to ${to}.csv`; a.click(); };
  }],

  Staff: ['admin', async () => {
    const [staff, pays] = await Promise.all([q(sb.from('staff').select('*').order('full_name')), q(sb.from('salary_payments').select('*, staff(full_name,position)').order('created_at',{ascending:false}).limit(100))]);
    main.innerHTML = `<div class="bar"><button class="primary" id="new">+ Add employee</button></div>
      ${table(['Name','Position','Salary','Status',''], staff.map(s=>[esc(s.full_name),esc(s.position),money(s.monthly_salary),s.is_active?'Working':'Left',
        btn('edit',s.id,'Edit')+(s.is_active?btn('pay',s.id,'Pay')+btn('left',s.id,'Remove'):'')]))}
      <h3>Payslips</h3>${table(['Month','Name','Net pay','Paid on',''], pays.map(p=>[p.period_month.slice(0,7),esc(p.staff.full_name),money(p.net_pay),p.paid_on||'—',btn('slip',p.id,'Payslip')+btn('del',p.id,'Delete')]))}`;
    const open = (s={}) => form(s.id?'Edit employee':'Add employee', [['full_name','Full name','text',s.full_name],['phone','Phone','tel',s.phone],['position','Position','text',s.position],
      ['monthly_salary','Monthly salary','number',s.monthly_salary??0],['is_active','Status','select',s.is_active??true,[[true,'Working'],[false,'Left']]]], async v => {
      if (!v.full_name.trim()) throw new Error('Name is required');
      await run(s.id ? sb.from('staff').update(v).eq('id',s.id).select().single() : sb.from('staff').insert(v));
    });
    $('#new').onclick = () => open();
    actions({
      edit: id => open(staff.find(s=>s.id===id)),
      left: async id => { if (confirm('Remove this employee? Their records are kept. Also disable their login under Users.')) { await q(sb.from('staff').update({is_active:false,left_on:today()}).eq('id',id)); show('Staff'); } },
      pay: id => { const s = staff.find(x=>x.id===id); form(`Pay ${esc(s.full_name)}`, [['month','Month','month',today().slice(0,7)],['base_salary','Salary','number',s.monthly_salary],['bonus','Bonus','number',0],['deductions','Deductions','number',0],['paid_on','Paid on','date',today()]], async v => {
        const { month, ...rest } = v; await run(sb.from('salary_payments').insert({...rest, paid_on: rest.paid_on||null, staff_id:id, period_month:month+'-01'})); }); },
      del: id => remove('salary_payments',id,'payment'),
      slip: id => { const p = pays.find(x=>x.id===id);
        dlg.innerHTML = `<h3>MUFTI'S BITE SHAWARMA</h3><p>Payslip for ${p.period_month.slice(0,7)}<br><b>${esc(p.staff.full_name)}</b> ${esc(p.staff.position)}</p>
          <p>Salary: ${money(p.base_salary)}<br>Bonus: ${money(p.bonus)}<br>Deductions: ${money(p.deductions)}<br><b>Net pay: ${money(p.net_pay)}</b><br>Paid on: ${p.paid_on||'not yet'}</p>
          <button id="pr">Print</button> <button id="x">Close</button>`;
        dlg.showModal(); dlg.querySelector('#pr').onclick = () => print(); dlg.querySelector('#x').onclick = () => dlg.close(); }
    });
  }],

  Users: ['admin', async () => {
    const list = await q(sb.from('profiles').select('*').order('created_at'));
    main.innerHTML = `<div class="bar"><button class="primary" id="new">+ Add login</button></div>${table(['Name','Role','Access',''],
      list.map(u=>[esc(u.full_name||'(no name)'),u.role,u.is_active?'Allowed':'Blocked', btn('edit',u.id,'Edit')+btn('pw',u.id,'New password')]))}`;
    const call = async body => { const { data, error } = await sb.functions.invoke('manage-users',{body});
      if (error) throw new Error((await error.context?.json?.().catch(()=>null))?.error || error.message); return data; };
    const roles = ROLES.map(r=>[r,r]);
    $('#new').onclick = () => form('Add login', [['full_name','Full name'],['email','Email','email'],['password','Password (8 or more)','password'],['role','Role','select','cashier',roles]], v => call({action:'create',...v}));
    actions({
      edit: id => { const u = list.find(x=>x.id===id);
        form('Edit user', [['full_name','Name','text',u.full_name],...(id===me.id?[]:[['role','Role','select',u.role,roles],['is_active','Access','select',u.is_active,[[true,'Allowed'],[false,'Blocked']]]])],
          v => run(sb.from('profiles').update(v).eq('id',id).select().single())); },
      pw: id => form('New password', [['password','New password (8 or more)','password']], v => call({action:'password',id,...v}))
    });
  }]
};

let current;
async function show(name) {
  current = name;
  document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('on', b.textContent===name));
  main.textContent = 'Loading…';
  await pages[name][1]();
}

function login(message = '') {
  $('#nav').innerHTML = ''; $('#out').hidden = true;
  main.innerHTML = `<form class="login"><h2>Sign in</h2><label>Email<input name="email" type="email" required></label><label>Password<input name="password" type="password" required></label>
    <p class="err">${esc(message)}</p><button class="primary">Sign in</button></form>`;
  main.querySelector('form').onsubmit = async e => { e.preventDefault();
    const { error } = await sb.auth.signInWithPassword(Object.fromEntries(new FormData(e.target)));
    error ? login(error.message) : start(); };
}

async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return login();
  me = (await sb.from('profiles').select('*').eq('id', session.user.id).single()).data;
  if (!me?.is_active) { await sb.auth.signOut(); return login('This account is not approved. Ask the administrator.'); }
  const allowed = Object.keys(pages).filter(k => pages[k][0].split(' ').includes(me.role));
  $('#nav').innerHTML = allowed.map(k=>`<button>${k}</button>`).join('');
  document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>show(b.textContent));
  $('#out').hidden = false;
  show(allowed[0]);
}
$('#out').onclick = async () => { await sb.auth.signOut(); login(); };
start();
