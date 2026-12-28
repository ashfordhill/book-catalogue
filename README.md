# Book Catalogue

![](.docs/book-haul.JPEG)

- 50% off hardcovers at Barnes & Noble. Oak Park just got a location of their own this year, which was nice considering we lost one of their local bookstores last year.
  - B&N apparently has this sale every year for the 2 days after Christmas (news to me!). This seems like interesting timing. I asked AI why and it's cause:
    - People get gift cards on Christmas
    - The in-person store requirement leads to people buying more other items (paperbacks, merch)
    - Clears inventory for Jan/Feb releases; shops will stock higher volume for holiday shopping season.
- Got mostly books I'm not gonna crack open and read front to back. Sometimes I hoard. I'm just preparing to have my own library room in my dream house someday, ok?! 
- Dungeon Crawler Carl books were great ($30 * 1/2) compared to Amazon prices so decided to just buy the rest. I tried to Kindle this series and I just can't do ebooks (nor audiobooks. can barely listen as it is).

## Hosted on <https://books.ashhill.dev>

With AI-generated covers! Cover themes can be swapped for [all books easily](public/config.json).

![](book-cover-generation.png)


## Latest Snapshot

<div align="center" style="display:flex;justify-content:center;gap:16px;flex-wrap:wrap;">
  <img src="timeline/screenshot-latest.png" width="600" style="margin:0 8px;" />
</div>

## GIF Timeline

<div align="center" style="display:flex;justify-content:center;gap:16px;flex-wrap:wrap;">
  <img src="timeline/timeline.gif" width="600" style="margin:0 8px;" />
</div>

## Maintenance

`public/books.json` is the source of truth for the book contents on the site.

The **Generate Book Covers** workflow uses FLUX.1 Schnell on Cloudflare Workers AI to generate background art for books with an empty `coverUrl`. Cover images contain artwork only. The catalogue displays the title separately. The current theme and final cover dimensions are set in `public/config.json`.

1. In [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/get-started/rest-api/), choose **Use REST API**, create a Workers AI API token, and copy the account ID.
2. In GitHub, go to **Settings → Secrets and variables → Actions** and add repository secrets named `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
3. Push the changes to `main` or run **Generate Book Covers** from the **Actions** tab after the updated workflow is on `main`.

Workers AI includes a [daily free quota](https://developers.cloudflare.com/workers-ai/platform/pricing/). On the Workers Free plan, requests fail once the quota is used up.

## TODO

- Change the search bar to search for title and not tags since we have a tag filter now.

- Have [idea for an animation](https://github.com/ashfordhill/background-friends) in the bg but need to figure out how to do it via AI tools.

- Need to fill out more books, write reviews..someday. Definitely..(!)

- A book dislike list could be cool. could have the buttons be like '❤️ Books' and '👎 Books'. I suppose the Review display and pop open box contents would be the same. Yeah, I'm doin this.
