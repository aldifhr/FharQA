#!/usr/bin/env node
/**
 * Controlled demo application for goal-based QA runs.
 *
 * Two deliberate defects are planted so the agent can prove it detects real
 * failures instead of only reporting successes:
 *   1. The cart page always claims the cart is empty, even after adding an item.
 *   2. Checkout submits but never returns a confirmation.
 *
 * Everything else is intentionally correct.
 */
import { createServer } from "node:http";

const HOST = "127.0.0.1";

const PRODUCTS = [
  {
    id: "1",
    name: "Aurora Mug",
    price: "$18.00",
    description: "Stoneware mug with a matte glaze.",
    tag: "mug",
  },
  {
    id: "2",
    name: "Trail Bottle",
    price: "$24.00",
    description: "Insulated bottle that keeps drinks cold for 24 hours.",
    tag: "bottle",
  },
  {
    id: "3",
    name: "Desk Lamp",
    price: "$46.00",
    description: "Adjustable lamp with three brightness levels.",
    tag: "lamp",
  },
];

function shell(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Demo Shop</title></head>
<body>
<header>
  <a href="/">Demo Shop</a>
  <nav>
    <a href="/catalog">Catalog</a>
    <a href="/cart">Cart</a>
    <a href="/account">Account</a>
  </nav>
</header>
<main>${body}</main>
<footer><small>Demo application for QA agent testing.</small></footer>
</body></html>`;
}

function productCard(product) {
  return `<article>
  <h2><a href="/product/${product.id}">${product.name}</a></h2>
  <p>${product.description}</p>
  <p>${product.price}</p>
</article>`;
}

export function startDemoApp({ port = 0 } = {}) {
  const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? HOST}`);
  const send = (status, title, body) => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    res.end(shell(title, body));
  };
  const cookies = Object.fromEntries(
    (req.headers.cookie ?? "")
      .split(";")
      .map((part) => part.trim().split("="))
      .filter((pair) => pair.length === 2),
  );
  const signedIn = cookies.session === "demo-session";

  if (url.pathname === "/") {
    send(
      200,
      "Home",
      `<h1>Demo Shop</h1>
       <p>Everyday goods for testing goal-based agents.</p>
       <a href="/catalog">Browse the catalog</a>`,
    );
    return;
  }

  if (url.pathname === "/catalog") {
    send(
      200,
      "Catalog",
      `<h1>Catalog</h1>
       <form role="search" action="/search" method="get">
         <label>Search products <input type="search" name="q" placeholder="Search products"></label>
         <button type="submit">Search</button>
       </form>
       ${PRODUCTS.map(productCard).join("\n")}`,
    );
    return;
  }

  if (url.pathname === "/search") {
    const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
    const matches = PRODUCTS.filter(
      (product) =>
        product.name.toLowerCase().includes(query) ||
        product.tag.includes(query) ||
        product.description.toLowerCase().includes(query),
    );
    send(
      200,
      "Search results",
      `<h1>Search results</h1>
       <p>${matches.length} result(s) for “${query || "everything"}”</p>
       ${matches.length > 0 ? matches.map(productCard).join("\n") : "<p>No products matched your search.</p>"}
       <a href="/catalog">Back to catalog</a>`,
    );
    return;
  }

  const productMatch = url.pathname.match(/^\/product\/(\d+)$/);
  if (productMatch) {
    const product = PRODUCTS.find((item) => item.id === productMatch[1]);
    if (!product) {
      send(404, "Product not found", `<h1>Product not found</h1>`);
      return;
    }
    send(
      200,
      product.name,
      `<h1>${product.name}</h1>
       <p>${product.description}</p>
       <p>${product.price}</p>
       <form action="/cart" method="get">
         <input type="hidden" name="add" value="${product.id}">
         <button type="submit">Add to cart</button>
       </form>
       <a href="/catalog">Back to catalog</a>`,
    );
    return;
  }

  if (url.pathname === "/cart") {
    const added = url.searchParams.get("add");
    const addedProduct = PRODUCTS.find((product) => product.id === added);
    // DELIBERATE DEFECT: the cart never reflects an added item.
    send(
      200,
      "Cart",
      `<h1>Your cart</h1>
       ${
         addedProduct
           ? `<p>Added ${addedProduct.name} to the cart.</p>`
           : ""
       }
       <p>Your cart is empty</p>
       <form action="/checkout" method="get">
         <button type="submit">Checkout</button>
       </form>
       <a href="/catalog">Continue shopping</a>`,
    );
    return;
  }

  if (url.pathname === "/checkout") {
    // DELIBERATE DEFECT: checkout never confirms the order.
    send(
      200,
      "Checkout",
      `<h1>Checkout</h1>
       <p>Order summary</p>
       <form action="/checkout" method="get">
         <button type="submit">Place order</button>
       </form>`,
    );
    return;
  }

  if (url.pathname === "/login") {
    if (req.method === "POST") {
      send(405, "Login", `<h1>Login</h1><p>Use the form.</p>`);
      return;
    }
    const failed = url.searchParams.get("failed") === "1";
    send(
      200,
      "Login",
      `<h1>Login</h1>
       ${failed ? "<p role=\"alert\">Invalid username or password</p>" : ""}
       <form action="/session" method="get">
         <label>Username <input type="text" name="username" required></label>
         <label>Password <input type="password" name="password" required></label>
         <button type="submit">Sign in</button>
       </form>`,
    );
    return;
  }

  if (url.pathname === "/session") {
    const username = url.searchParams.get("username") ?? "";
    const password = url.searchParams.get("password") ?? "";
    if (username === "demo" && password === "demo1234") {
      res.writeHead(302, {
        "set-cookie": "session=demo-session; Path=/; HttpOnly",
        location: "/account",
      });
      res.end();
      return;
    }
    res.writeHead(302, { location: "/login?failed=1" });
    res.end();
    return;
  }

  if (url.pathname === "/account") {
    if (!signedIn) {
      res.writeHead(302, { location: "/login" });
      res.end();
      return;
    }
    send(
      200,
      "Account",
      `<h1>Account</h1>
       <p>Signed in as demo</p>
       <dl><dt>Plan</dt><dd>Demo</dd><dt>Email</dt><dd>demo@example.test</dd></dl>`,
    );
    return;
  }

  send(404, "Not found", `<h1>Not found</h1><a href="/">Home</a>`);
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, HOST, () => {
      const address = server.address();
      const bound = typeof address === "object" && address ? address.port : port;
      resolve({
        server,
        base: `http://${HOST}:${bound}`,
        close: () =>
          new Promise((done) => {
            server.close(() => done());
          }),
      });
    });
  });
}


