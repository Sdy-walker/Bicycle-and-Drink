// 카드 덱 생성 함수
export function createDeck() {
    let deck = [];
    // 힘 카드는 6세트 (비중 높임)
    for(let i=0; i<6; i++) {
        for(let v=1; v<=5; v++) deck.push({ type: '힘(뺀치/가위/절단기/톱)', value: v, color: '#e53e3e' });
    }
    // 관찰력, 기억력은 3세트
    for(let i=0; i<3; i++) {
        for(let v=1; v<=5; v++) deck.push({ type: '관찰력(열쇠)', value: v, color: '#38a169' });
        for(let v=1; v<=5; v++) deck.push({ type: '기억력(비밀번호)', value: v, color: '#3182ce' });
    }
    // 덱 섞기 (무작위)
    return deck.sort(() => Math.random() - 0.5);
}

// 덱에서 카드 한 장 뽑기
export function drawCard(deck) {
    if (deck.length === 0) {
        alert("덱이 비었습니다! 버린 카드를 섞어야 합니다.");
        return null; // 실제 게임에선 여기서 재활용 로직 추가
    }
    return deck.pop();
}