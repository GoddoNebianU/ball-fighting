const BLOCKED_WORDS: &[&str] = &[
    "asshole",
    "bastard",
    "bitch",
    "cunt",
    "dick",
    "faggot",
    "fuck",
    "fucker",
    "fucking",
    "motherfucker",
    "nigga",
    "nigger",
    "penis",
    "porn",
    "pussy",
    "rape",
    "retard",
    "shit",
    "slut",
    "whore",
];

fn is_word_char(c: char) -> bool {
    c.is_ascii_alphanumeric()
}

/// Replace blocked words with asterisks while keeping benign substrings intact.
pub fn filter_text(input: &str) -> String {
    if input.is_empty() {
        return String::new();
    }
    let lower = input.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    let mut blocked = vec![false; input.len()];
    for word in BLOCKED_WORDS {
        for (start, _) in lower.match_indices(word) {
            let end = start + word.len();
            let before_ok = start == 0
                || !bytes
                    .get(start - 1)
                    .is_some_and(|b| is_word_char(*b as char));
            let after_ok =
                end == bytes.len() || !bytes.get(end).is_some_and(|b| is_word_char(*b as char));
            if before_ok && after_ok {
                blocked[start..end].fill(true);
            }
        }
    }
    if !blocked.iter().any(|b| *b) {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    for (idx, ch) in input.char_indices() {
        if blocked[idx] {
            out.push('*');
        } else {
            out.push(ch);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filters_case_insensitive_blocked_words_and_keeps_benign_text() {
        let text = "Hello FUCKING idiot, 你好 Sussex";
        let filtered = filter_text(text);
        assert!(!filtered.to_ascii_lowercase().contains("fuck"));
        assert!(filtered.contains("你好"));
        assert!(filtered.contains("Sussex"));
    }

    #[test]
    fn filters_multiple_words_and_word_boundaries() {
        let filtered = filter_text("Fuck, shit. Classic fucking.");
        assert!(!filtered.to_ascii_lowercase().contains("fuck"));
        assert!(!filtered.to_ascii_lowercase().contains("shit"));
        assert!(filtered.contains("Classic"));
    }
}
