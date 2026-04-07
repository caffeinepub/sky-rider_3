import Array "mo:core/Array";
import Map "mo:core/Map";
import Order "mo:core/Order";
import Runtime "mo:core/Runtime";
import Nat "mo:core/Nat";
import Text "mo:core/Text";

actor {
  type ScoreEntry = {
    playerName : Text;
    score : Nat;
  };

  module ScoreEntry {
    public func compare(entry1 : ScoreEntry, entry2 : ScoreEntry) : Order.Order {
      Nat.compare(entry2.score, entry1.score);
    };
  };

  let scores = Map.empty<Text, ScoreEntry>();

  public shared ({ caller }) func submitScore(playerName : Text, score : Nat) : async () {
    if (scores.containsKey(playerName)) { Runtime.trap("This player already has a score."); };
    let entry : ScoreEntry = {
      playerName;
      score;
    };
    scores.add(playerName, entry);
  };

  public query ({ caller }) func getTopScores() : async [ScoreEntry] {
    scores.values().toArray().sort().sliceToArray(0, Nat.min(10, scores.size()));
  };
};
