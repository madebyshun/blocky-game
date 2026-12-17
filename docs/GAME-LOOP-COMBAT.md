# BaseCity: vòng chơi có chiến đấu (bản nháp để duyệt)

Ngày 17/12/2026. Chưa có code nào được sửa theo bản này.

## 1. Vấn đề hiện tại (đọc từ code)

- Đào, craft và xây không có lý do gì để làm ngoài XP. Không có áp lực, không mất gì, không có kẻ địch.
- Energy không bao giờ bị tiêu, nên đèn, cây, pin và Solar đều vô dụng.
- 3 vật phẩm tiêu hao (Espresso, Overclock, Warp Beacon) không dùng được. Các skill meme luôn ở trạng thái "none".
- Billboard và tượng vàng hứa cộng Silicon nhưng code không cộng.
- Cuối game, chip chất đống mà không có gì để mua.
- Người khác không thấy lô đất, tên hay điểm của bạn.
- Máy chủ tin hoàn toàn vào số liệu trình duyệt gửi lên, nên ai cũng tự cộng được tài nguyên. Chưa thể gắn thưởng thật vào điểm.

Theo bộ kỹ năng threejs-gameplay-systems, game đang trượt các bài kiểm tra: "phần thưởng không thay đổi gì", "bỏ qua cơ chế chính vẫn tiến lên được", "không gian chỉ để trang trí".

## 2. Lời hứa với người chơi

> Giữ và mở rộng khu của bạn ở BaseCity: đào và chế tạo để trang bị, chiến đấu để lấy thứ chỉ chiến đấu mới có.

**Hợp đồng vòng chơi.** Người chơi **đào và chế tạo** để **trang bị vũ khí và công sự**, trong khi **Glitch (quái lỗi) tấn công mỏ, lô đất và thành phố**.
- Thắng: được **Core**, thứ chỉ rơi từ chiến đấu, dùng cho đồ cấp cao và điểm mùa.
- Thua: công trình bị hỏng, rig ngừng chạy cho đến khi sửa bằng Silicon và Chip.

## 3. Mỗi tài nguyên dùng vào việc gì

| Tài nguyên | Lấy từ đâu | Dùng vào |
|---|---|---|
| Silicon | Đào ở mỏ (tốn Energy) | Đạn, sửa công trình, tường |
| Chip | Chip Fab (10 Si → 4 Chip), rig trên lô đất | Vũ khí, tháp súng, nâng cấp |
| Core (mới) | Chỉ rơi từ quái, boss và Rift | Vũ khí và tháp cấp 3, điểm mùa, nâng rig |
| Energy (sửa lại) | Tự hồi, máy phát trên lô đất | Đào, kỹ năng chiến đấu, lướt né |

Tất cả tài nguyên đều có chỗ tiêu lặp lại (đạn, sửa chữa, Energy), nên kinh tế không bị ứ.

## 4. Ba nơi chiến đấu

1. **Mỏ có quái (bản thử đầu tiên).** Glitch nhỏ đi lang thang quanh mỏ. Muốn đào yên phải dọn chúng. Mỏ sâu hơn cho Silicon tốt hơn nhưng quái mạnh hơn. Đây là quyết định rủi ro và phần thưởng ngay trong 30 giây đầu.
2. **Ca đêm ở lô đất (thủ thành).** Người chơi tự bấm bắt đầu, chơi 3–5 phút theo từng đợt. Quái đi theo đường vào lô 3×3. Đặt tháp, tường và rig ở đâu là quyết định chính. Thua thì rig hỏng. Không có tấn công khi người chơi offline.
3. **Rift (hầm ngục).** Một lần chơi khoảng 5 phút, có boss ở cuối, rơi Core. Mỗi ngày tính 3 lần tốt nhất cho điểm mùa. Bắt đầu với chơi một mình, sau mở chơi theo đội.

Đấu người với người để sau, ở một đấu trường riêng, và cần máy chủ thời gian thực.

## 5. Chiến đấu

- **Ba loại vũ khí:**
  - Cuốc hoặc búa: cận chiến, có sẵn từ đầu.
  - Blaster: bắn xa, tốn đạn Silicon.
  - Gậy Arc: phép thuật, tốn Energy.
- **Thao tác:** tấn công, lướt né (tốn Energy), một kỹ năng hồi chiêu.
- Mỗi đòn của quái có dấu hiệu báo trước và có cách né.
- **Cảm giác đánh:** khựng hình khi trúng, rung màn hình, số sát thương, âm thanh. Theo `game-feel.md`.
- Các vật phẩm tiêu hao có việc để làm: Espresso tăng tốc, Overclock nhân đôi sát thương 20 giây, Warp Beacon về nhà.

## 6. Lô đất thành căn cứ

Mỗi ô trong 9 ô có vai trò rõ ràng:
- **Rig:** thu nhập.
- **Tháp súng:** thủ.
- **Tường:** chặn đường.
- **Máy phát:** Energy.
- **Lò rèn:** mở công thức cấp cao.
- **Cột khiên:** giảm hư hại.

Billboard và tượng là trang trí kiêm danh tiếng, và sẽ hiện cho người khác thấy khi họ ghé qua.

## 7. Nhịp chơi

- **5–30 giây:** đánh quái, đào, né.
- **1–5 phút:** một chuyến đào, rồi craft đạn và sửa, rồi đánh một ca đêm hoặc một Rift, rồi nâng cấp.
- **Mỗi ngày:** 3 hợp đồng (đổi sang đánh quái, thủ thành, Rift) và 3 lần Rift được tính điểm.
- **Mỗi mùa (4–6 tuần):** bảng xếp hạng, guild, thưởng cuối mùa. Thưởng token và USDC chỉ bật khi có kiểm tra phía máy chủ.

## 8. Điều kiện trước khi có thưởng thật

- Máy chủ giới hạn tốc độ tăng tài nguyên. Kết quả Rift được kiểm bằng seed và nhật ký sự kiện.
- Mỗi người chỉ một tài khoản tính điểm (X hoặc ví). Lọc theo kết nối mạng như vibe/vibe.
- Không bán thứ gì tăng sức mạnh hoặc tăng điểm. Đồ bán chỉ là trang trí.

## 9. Các bước build

| Bước | Nội dung | Cần máy chủ mới? |
|---|---|---|
| M1 | Mỏ có quái + 1 vũ khí + Energy được tiêu + tiêu hao dùng được. Một trận chơi trọn vẹn. | Không |
| M2 | Ca đêm thủ thành trên lô đất, tháp súng, tường, hư hại và sửa chữa | Không |
| M3 | Rift + boss + Core + 3 lần tính điểm mỗi ngày | Không |
| M4 | Kiểm tra phía máy chủ + bảng xếp hạng mùa | Không (dùng Vercel + KV) |
| M5 | Guild, Rift theo đội, boss chung | Có (thời gian thực) |
| M6 | Task Board mới: người chơi đăng việc trả bằng tài nguyên, sau đó bằng USDC/token | Không |

Mỗi bước phải chơi được và qua các bài kiểm tra "vui" trước khi sang bước sau.
