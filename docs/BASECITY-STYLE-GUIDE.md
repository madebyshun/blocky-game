# BaseCity Official Brand & Visual Style Guide (Web, Memes, Posters & Clips)

Đồng bộ chuẩn nhận diện thương hiệu trực tiếp từ website chính thức `basecity.space` (`src/site.css`, `src/home.css`, `index.html`, bộ `public/og-white/` và `public/fonts/`).

## 1. Logo & Brand Mark (Chuẩn `basecity.space`)
- **Logo Lockup chính (`■ BaseCity`):** Ô vuông bo góc nhẹ màu **Base Blue (`#0052ff`)** có cạnh vát bóng voxel (`box-shadow: inset -3px -3px 0 rgba(0,0,0,0.35), 2px 2px 0 #000`) đặt bên trái chữ **`BaseCity`** (hoặc **`BASECITY`**).
- **Footer / URL Lockup:** `■ basecity.space` đặt góc dưới trái trên ảnh OG / poster / meme.
- **Avatar Icon (Tab/PFP phụ):** `public/favicon.svg` (Blocky đội mũ bảo hộ vàng trên nền xanh `#0052ff`).
- **Quy tắc dùng trong clip:**
  - **Intro 2.8s đầu:** Kicker `LIVE ON BASE · BUILDING RIGHT NOW` (chấm xanh `#2ee87a`) + lockup `■ BASECITY` (font `Silkscreen`) + đường gạch nhấn vàng `#ffc83d` + dòng phụ `A city on Base, built 24/7 by Blockies.` trên nền Obsidian `#0d0e11` tỏa nhẹ ánh Base Blue `#0052ff`.
  - **Watermark trong clip:** Góc trên trái gọn nhẹ `■ BASECITY` (tự động ẩn khi bật `?clean=1`).
  - **Outro chốt thương hiệu:** `[■]` + `BASECITY` (trắng) + `THE CITY IS YOURS.` (vàng `#ffc83d`) + nút/tag Base Blue `#0052ff` ghi `BASECITY.SPACE`.

## 2. Hệ thống Font chữ (Typography)
BaseCity có 2 bối cảnh hiển thị rõ rệt:
1. **Web App, Game HUD & Video Trailer (`src/site.css`, `index.html`):**
   - **Display / Headline:** `Silkscreen` (`400`, `700`), viết hoa, bóng đổ cứng kiểu voxel (`0 4px 0 #000` / `0 5px 0 #000`).
   - **Body / Subtitle / Nút bấm:** `Inter` (`500`, `700`, `800`).
   - **Badge / Tag / Số liệu / CA:** `JetBrains Mono` (`500`, `700`), viết hoa có tracking (`0.04em–0.08em`).
2. **Poster sáng, OG Card & Ảnh Meme (`public/og-white/`, `public/fonts/lilita-one.woff2`):**
   - **Display / Meme Caption:** `Lilita One` (đậm, bo tròn thân thiện, màu xanh mực đậm `#0b1426` trên nền trắng `#ffffff` hoặc trắng viền tối trên nền ảnh 3D).

## 3. Bảng màu chuẩn BaseCity (KHÔNG nhầm với Cyan Neon của Blue Agent)
- **Base Blue (`--base`, màu thương hiệu chính):** `#0052ff` (logo, nút primary, điểm nhấn chính)
- **Gold Accent (`--accent`, màu highlight chữ/tiêu đề dòng 2):** `#ffc83d`
- **Emerald Up (`--up`, trạng thái Live / tăng trưởng / USDC):** `#2ee87a`
- **Coral Down (`--down`):** `#ff5c6c`
- **Dark Mode Web / Video (`--bg`, `--panel`, `--panel-2`, `--line`):** `#0d0e11`, `#14161b`, `#1c1f27`, `#272b36`, viền vuông sắc nét `1px`, bo góc nhỏ `4px–6px` (không bo tròn neon kiểu cyberpunk).
- **Light Mode OG / Poster / Meme (`public/og-white/`):** Nền trắng tinh `#ffffff`, chữ mực đậm `#0b1426`, đảo voxel 3D nhiều màu tươi sáng (cỏ xanh lá, nước kênh xanh trong, nhà gạch/đỏ/vàng/xanh, Blocky nổi bật).
- **Lưu ý quan trọng:** Không dùng lưới cyberpunk hay tông cyan neon làm màu UI/chữ thương hiệu BaseCity. Ánh sáng lục lam (`#38e8ff`) chỉ dùng cục bộ cho các vật phẩm phát sáng trong game (quặng Silicon, hologram) và lan nhẹ lên bề mặt sát cạnh.

## 4. Phong cách Đồ họa 3D Voxel (Poster, Meme & Trailer)
- Hình học voxel chế tác tỉ mỉ, đường nét sắc sảo, các cạnh vát nhẹ, đổ bóng tiếp xúc mềm mại (`GTAOPass` + đĩa bóng tiếp xúc) và ánh sáng sạch.
- Phân tách rõ tiền cảnh – trung cảnh – hậu cảnh; key light trung tính ấm có hướng rõ rệt + rim light vừa phải tách nổi dáng Blocky.
- Giữ khuôn mặt, bàn tay và vật phẩm sắc nét; DOF rất nhẹ cho tòa nhà xa; tiết chế bloom và tránh bão hòa xanh dương quá gắt.
- Luôn chừa vùng thoáng sạch cho tiêu đề hoặc caption meme; không dùng emoji/icon thừa trong giao diện.
