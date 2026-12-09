// Behavioural reference: the same neurons as plain weighted sums. Yosys can prove flyone_step equals this.
module flyone_ref (input wire [34:0] x, output wire [1:0] y);
  wire signed [15:0] u0 = 16'sd0 + $signed({1'b0, x[0]}) * 1 + $signed({1'b0, x[1]}) * 1 + $signed({1'b0, x[2]}) * 1 + $signed({1'b0, x[3]}) * 1 + $signed({1'b0, x[4]}) * 1 + $signed({1'b0, x[5]}) * 1 + $signed({1'b0, x[6]}) * 1 + $signed({1'b0, x[7]}) * 1 + $signed({1'b0, x[8]}) * 1 + $signed({1'b0, x[9]}) * 1 + $signed({1'b0, x[10]}) * 1 + $signed({1'b0, x[11]}) * 1 - $signed({1'b0, x[12]}) * 7 - $signed({1'b0, x[13]}) * 6 - $signed({1'b0, x[14]}) * 6 - $signed({1'b0, x[15]}) * 5 + $signed({1'b0, x[32]}) * 28;   // GF_720575940622838154
  assign y[0] = (u0 >= 16'sd4);
  wire signed [15:0] u1 = 16'sd0 + $signed({1'b0, x[16]}) * 1 + $signed({1'b0, x[17]}) * 1 + $signed({1'b0, x[18]}) * 1 + $signed({1'b0, x[19]}) * 1 + $signed({1'b0, x[20]}) * 1 + $signed({1'b0, x[21]}) * 1 + $signed({1'b0, x[22]}) * 1 + $signed({1'b0, x[23]}) * 1 + $signed({1'b0, x[24]}) * 1 + $signed({1'b0, x[25]}) * 1 + $signed({1'b0, x[26]}) * 1 + $signed({1'b0, x[27]}) * 1 - $signed({1'b0, x[28]}) * 7 - $signed({1'b0, x[29]}) * 6 - $signed({1'b0, x[30]}) * 6 - $signed({1'b0, x[31]}) * 6 + $signed({1'b0, x[32]}) * 29;   // GF_720575940632499757
  assign y[1] = (u1 >= 16'sd4);
endmodule
